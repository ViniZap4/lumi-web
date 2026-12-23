// @vitest-environment jsdom
//
// EditorSession: join rule (empty doc, wait for sync), single-note
// lifecycle, offline/reconnect merge, auth-failure reconnect stop.
// The server side is simulated by FakeServer (see src/test/fake-provider.ts).

import { describe, it, expect, beforeEach, vi } from 'vitest';
import * as Y from 'yjs';
import { EditorSession, ORIGIN_INIT_FROM_FILE } from './editor-session.svelte.ts';
import { FakeProvider, fakeServer, fakeProviderFactory, flushMicrotasks } from '../test/fake-provider.ts';

const USER = { id: 'u1', username: 'ana', display_name: 'Ana' };
const ROOM = 'n1/sync';
const BODY = '# Title\n\nhello world\n';

const SERVER = 'https://lumi.work.com';

function newSession(opts: Partial<ConstructorParameters<typeof EditorSession>[4]> = {}) {
  return new EditorSession('v1', 'n1', 'tk', USER, {
    serverUrl: SERVER,
    providerFactory: fakeProviderFactory(),
    probeAuth: async () => 'ok',
    ...opts,
  });
}

beforeEach(() => {
  fakeServer.reset();
});

describe('join rule', () => {
  it('starts empty, then adopts the server text on sync without duplicating it', async () => {
    fakeServer.seed(ROOM, BODY);
    const s = newSession();
    expect(s.ytext.toString()).toBe(''); // never seeded locally
    expect(s.synced).toBe(false);

    await s.whenSynced();
    expect(s.synced).toBe(true);
    expect(s.ytext.toString()).toBe(BODY);
    expect(fakeServer.text(ROOM)).toBe(BODY); // server text unchanged
    expect(s.emptyAtSync).toBe(false);
    s.destroy();
  });

  it('test vector: seeding locally before connecting duplicates the body (the old bug)', async () => {
    fakeServer.seed(ROOM, BODY);
    const doc = new Y.Doc();
    doc.getText('content').insert(0, BODY); // what VaultHomeView used to do
    const p = new FakeProvider('ws://x', ROOM, doc);
    await flushMicrotasks();
    expect(p.synced).toBe(true);
    expect(doc.getText('content').toString()).toBe(BODY + BODY);
    expect(fakeServer.text(ROOM)).toBe(BODY + BODY);
    p.destroy();
  });

  it('two clients joining concurrently converge on the single server copy', async () => {
    fakeServer.seed(ROOM, BODY);
    const a = newSession();
    const b = newSession();
    await Promise.all([a.whenSynced(), b.whenSynced()]);
    expect(a.ytext.toString()).toBe(BODY);
    expect(b.ytext.toString()).toBe(BODY);
    a.ytext.insert(0, 'A');
    b.ytext.insert(b.ytext.length, 'B');
    expect(a.ytext.toString()).toBe('A' + BODY + 'B');
    expect(b.ytext.toString()).toBe('A' + BODY + 'B');
    a.destroy();
    b.destroy();
  });

  it('flags an empty server doc and only initialises from file on explicit request', async () => {
    const s = newSession();
    expect(s.initialiseFromFile(BODY)).toBe(false); // not synced yet
    await s.whenSynced();
    expect(s.emptyAtSync).toBe(true);
    let origin: unknown;
    s.ydoc.on('afterTransaction', (tr) => (origin = tr.origin));
    expect(s.initialiseFromFile(BODY)).toBe(true);
    expect(origin).toBe(ORIGIN_INIT_FROM_FILE);
    expect(fakeServer.text(ROOM)).toBe(BODY);
    expect(s.initialiseFromFile(BODY)).toBe(false); // no longer empty
    expect(fakeServer.text(ROOM)).toBe(BODY);
    s.destroy();
  });
});

describe('reconnect', () => {
  it('stays editable offline and merges offline edits with concurrent remote edits', async () => {
    fakeServer.seed(ROOM, 'abc');
    const s = newSession();
    await s.whenSynced();
    const p = fakeServer.providers[0];

    p.serverClose(1006);
    expect(s.status).toBe('disconnected');
    expect(s.synced).toBe(true); // sync gate does not flip back

    s.ytext.insert(3, 'X'); // offline local edit: abcX
    fakeServer.doc(ROOM).getText('content').insert(0, 'R'); // remote: Rabc
    expect(s.ytext.toString()).toBe('abcX');

    p.reconnect();
    expect(s.status).toBe('connected');
    expect(s.ytext.toString()).toBe('RabcX');
    expect(fakeServer.text(ROOM)).toBe('RabcX');
    s.destroy();
  });
});

describe('auth failure', () => {
  it('stops reconnecting on close code 4401 and reports auth failure', async () => {
    const onAuthFailure = vi.fn();
    const s = newSession({ onAuthFailure });
    await s.whenSynced();
    const p = fakeServer.providers[0];
    p.serverClose(4401);
    expect(s.stopped).toBe(true);
    expect(s.status).toBe('closed');
    expect(p.shouldConnect).toBe(false);
    expect(onAuthFailure).toHaveBeenCalledTimes(1);
  });

  it('1008 (socket cap) backs off 30–60 s and retries with a calm notice, never logs out', async () => {
    const onAuthFailure = vi.fn();
    const s = newSession({ onAuthFailure });
    await s.whenSynced();
    vi.useFakeTimers();
    try {
      const p = fakeServer.providers[0];
      p.serverClose(1008);
      expect(s.stopped).toBe(false);
      expect(s.status).toBe('disconnected');
      expect(s.lastError).toMatch(/muitas conexões/i);
      expect(p.shouldConnect).toBe(false); // y-websocket's short backoff is off
      vi.advanceTimersByTime(29_000);
      expect(p.shouldConnect).toBe(false);
      vi.advanceTimersByTime(7_000);
      expect(p.shouldConnect).toBe(true);
      expect(onAuthFailure).not.toHaveBeenCalled();
      s.destroy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('1008 backoff grows to 60 s and the timer dies with the session', async () => {
    const { tooManyBackoffMs } = await import('./editor-session.svelte.ts');
    expect(tooManyBackoffMs(0, () => 0)).toBe(30_000);
    expect(tooManyBackoffMs(1, () => 0.999)).toBeLessThan(65_000);
    expect(tooManyBackoffMs(3, () => 0)).toBe(60_000);
    const s = newSession();
    await s.whenSynced();
    vi.useFakeTimers();
    try {
      const p = fakeServer.providers[0];
      p.serverClose(1008);
      s.destroy();
      vi.advanceTimersByTime(70_000);
      expect(p.shouldConnect).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('probes auth after repeated failed upgrades and stops when the token is dead', async () => {
    fakeServer.autoSync = false;
    const onAuthFailure = vi.fn();
    const probeAuth = vi.fn(async () => 'unauthorized' as const);
    const s = newSession({ onAuthFailure, probeAuth });
    await flushMicrotasks();
    const p = fakeServer.providers[0];
    p.disconnect(); // pretend the socket never opened
    p.shouldConnect = true;
    s.status = 'connecting';
    // HTTP 401 on upgrade → browser reports close 1006 before open.
    (s as any).openedThisAttempt = false;
    p.serverClose(1006, false);
    expect(probeAuth).not.toHaveBeenCalled();
    p.serverClose(1006, false);
    await flushMicrotasks();
    expect(probeAuth).toHaveBeenCalledTimes(1);
    expect(s.stopped).toBe(true);
    expect(p.shouldConnect).toBe(false);
    expect(onAuthFailure).toHaveBeenCalledTimes(1);
    s.destroy();
  });

  it('keeps retrying when the probe says the session is fine', async () => {
    fakeServer.autoSync = false;
    const s = newSession({ probeAuth: async () => 'ok' });
    await flushMicrotasks();
    (s as any).openedThisAttempt = false;
    const p = fakeServer.providers[0];
    p.serverClose(1006, false);
    p.serverClose(1006, false);
    await flushMicrotasks();
    expect(s.stopped).toBe(false);
    expect(s.lastError).toMatch(/tentando de novo/i);
    s.destroy();
  });
});

describe('single-note lifecycle', () => {
  it('destroy() tears down provider and doc; late events are ignored', async () => {
    fakeServer.autoSync = false;
    const s = newSession();
    await flushMicrotasks();
    const p = fakeServer.providers[0];
    s.destroy();
    expect(p.destroyed).toBe(true);
    expect(s.isDestroyed).toBe(true);
    expect(s.status).toBe('closed');
    p.emit('sync', [true]);
    expect(s.synced).toBe(false);
    s.destroy(); // idempotent
  });

  it('a new session for another note never inherits the previous doc', async () => {
    fakeServer.seed('n1/sync', 'note one');
    fakeServer.seed('n2/sync', 'note two');
    const a = newSession();
    await a.whenSynced();
    a.destroy();
    const b = new EditorSession('v1', 'n2', 'tk', USER, { serverUrl: SERVER, providerFactory: fakeProviderFactory() });
    await b.whenSynced();
    expect(b.ydoc).not.toBe(a.ydoc);
    expect(b.ytext.toString()).toBe('note two');
    expect(fakeServer.text('n2/sync')).toBe('note two');
    expect(fakeServer.text('n1/sync')).toBe('note one');
    b.destroy();
  });

  it('builds the per-note sync URL with the token as a query param', () => {
    const s = newSession();
    const p = s.provider as unknown as FakeProvider;
    expect(p.url).toMatch(/\/api\/vaults\/v1\/notes\/n1\/sync\?token=tk$/);
    s.destroy();
  });
});

describe('what the others in the note are told (LUMI-406)', () => {
  const told = (s: EditorSession) => s.provider.awareness.getLocalState();
  const WHO = { id: 'id-1', username: 'ana@example.com', display_name: 'Ana' };

  it('neither the username nor the account id; a value the own windows share', async () => {
    const mk = (note = 'n1') => new EditorSession('v1', note, 'tk', WHO, { serverUrl: SERVER, providerFactory: fakeProviderFactory(), probeAuth: async () => 'ok' });
    const [a, b, c] = [mk(), mk(), mk('n2')];
    const self = (s: EditorSession) => (told(s)!.user as { self?: string }).self;
    await vi.waitFor(() => expect([a, b, c].every(self)).toBe(true));
    expect(self(a)).toMatch(/^[0-9a-f]{16}$/);
    expect([self(b) === self(a), self(c) === self(a)]).toEqual([true, false]);
    expect(Object.keys(told(a)!.user as object).sort()).toEqual(['color', 'colorLight', 'name', 'self']);
    expect(JSON.stringify(told(a))).not.toMatch(/ana@example\.com|id-1/);
    for (const s of [a, b, c]) s.destroy();
  });

  it('without a display name, only what comes before the "@"', () => {
    const s = new EditorSession('v1', 'n1', 'tk', { ...WHO, display_name: '' }, { serverUrl: SERVER, providerFactory: fakeProviderFactory(), probeAuth: async () => 'ok' });
    expect((told(s)!.user as { name: string }).name).toBe('ana');
    s.destroy();
  });

  it('what a peer says is made safe before it is listed, and a crowd is cut', () => {
    const s = newSession();
    const a = s.provider.awareness;
    const say = (id: number, user: unknown) => a.states.set(id, { user });
    say(11, { name: 5, color: '#9ece6a; position: fixed' });
    say(12, { name: {}, color: {} });
    say(13, { name: 'n'.repeat(1 << 20), color: '#9ece6a' });
    say(14, 7);
    a.emit('change', [{ added: [11, 12, 13, 14], updated: [], removed: [] }, 'remote']);
    expect(s.peers).toEqual([
      { clientID: 11, name: 'guest', color: '#888888' },
      { clientID: 12, name: 'guest', color: '#888888' },
      { clientID: 13, name: 'n'.repeat(80), color: '#9ece6a' },
      { clientID: 14, name: 'guest', color: '#888888' },
    ]);
    for (let i = 100; i < 400; i++) say(i, { name: 'P' });
    a.emit('change', [{ added: [100], updated: [], removed: [] }, 'remote']);
    expect(s.peers.length).toBe(20);
    s.destroy();
  });

  it('a session that shows nobody stays so', async () => {
    const s = newSession({ headless: true });
    await new Promise((r) => setTimeout(r, 20));
    expect(told(s)).toBeNull();
    s.destroy();
  });
});

describe('account binding + sync-state inputs (SPEC-LIVROS)', () => {
  it("connects to the book's account server, not a global one", async () => {
    const s = new EditorSession('v9', 'n1', 'tk-b', USER, {
      serverUrl: 'http://192.168.1.5:8080/lumi',
      providerFactory: fakeProviderFactory(),
    });
    const p = fakeServer.providers.at(-1)!;
    expect(p.url).toBe('ws://192.168.1.5:8080/lumi/api/vaults/v9/notes/n1/sync?token=tk-b');
    s.destroy();
  });

  it('reports protocol states and pending offline edits until the next SyncStep2', async () => {
    fakeServer.seed(ROOM, 'abc');
    fakeServer.autoSync = false;
    const s = newSession();
    expect(s.protocolState).toBe('CONNECTING');
    await flushMicrotasks();
    expect(s.protocolState).toBe('SYNCING');
    const p = fakeServer.providers.at(-1)!;
    p.handshake();
    expect(s.protocolState).toBe('LIVE');
    expect(s.pending).toBe(false);

    p.serverClose(1006);
    expect(s.protocolState).toBe('OFFLINE');
    s.ytext.insert(0, 'x');
    expect(s.pending).toBe(true);

    p.reconnect();
    expect(s.protocolState).toBe('SYNCING');
    expect(s.pending).toBe(true);
    p.handshake();
    expect(s.protocolState).toBe('LIVE');
    expect(s.pending).toBe(false);
    expect(fakeServer.text(ROOM)).toBe('xabc');
    s.destroy();
    expect(s.protocolState).toBe('closed');
  });

  it('live edits on a synced connection are not pending', async () => {
    fakeServer.seed(ROOM, 'abc');
    const s = newSession();
    await s.whenSynced();
    s.ytext.insert(0, 'y');
    expect(s.pending).toBe(false);
    s.destroy();
  });
});
