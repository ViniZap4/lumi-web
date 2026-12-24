// @vitest-environment jsdom
//
// The server fails to apply one update and keeps the socket open: it parks
// everything the client sends after it, nobody else gets it, and only a new
// handshake (Step1/Step2, CRDT protocol §5) brings the missing piece.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import * as Y from 'yjs';
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness';
import * as syncProtocol from 'y-protocols/sync';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import { EditorSession, backoffMs, STALL_MS, type EditorSessionOptions, type ServerProbe } from './editor-session.svelte.ts';
import { OfflineStore, type ReplicaKey } from './offline-store.ts';
import { SessionPool } from './session-pool.ts';
import { fakeProviderFactory, fakeServer, type FakeProvider } from '../test/fake-provider.ts';
import { ApiError } from './types.ts';
import { ApiClient } from './api.ts';
import { makeServerProbe } from './lineage.ts';

const ANA = { id: 'u1', username: 'ana', display_name: 'Ana' };
const SERVER = 'https://notes.example.org';
const ROOM = 'n1/sync';
const KEY: ReplicaKey = { origin: SERVER, userID: 'u1', vaultID: 'v1', noteID: 'n1' };

let probes = 0;
let probeDown = false;
/** What the server says of the note's history (null: an older server). */
let epoch: string | null = 'e1';
const answer = (d: Y.Doc): ServerProbe => ({ sv: Y.decodeStateVector(Y.encodeStateVector(d)), text: d.getText('content').toString(), lineage: { epoch } });
const probe = async (): Promise<ServerProbe> => {
  probes++;
  if (probeDown) throw new ApiError(0, { error: 'network_error' });
  return answer(fakeServer.doc(ROOM));
};
const make = (store = new OfflineStore(null), o: Partial<EditorSessionOptions> = {}, ask = probe) =>
  new EditorSession('v1', 'n1', 'tk', ANA, {
    serverUrl: SERVER,
    providerFactory: fakeProviderFactory(),
    probeAuth: async () => 'ok',
    offline: { store, key: KEY, initial: null, lineage: { epoch }, probe: ask, win: null },
    ...o,
  });
const dials = () => (fakeServer.providers[0] as FakeProvider).urls.length;
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

let open: EditorSession[] = [];
async function live(...a: Parameters<typeof make>): Promise<EditorSession> {
  const s = make(...a);
  open.push(s);
  await pass(10);
  expect(s.liveSynced).toBe(true);
  return s;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  fakeServer.reset();
  fakeServer.seed(ROOM, 'base');
  probes = 0;
  probeDown = false;
  epoch = 'e1';
});
afterEach(() => {
  for (const s of open) s.destroy();
  open = [];
  fakeServer.reset();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('the server swallows one update and keeps the socket', () => {
  it('everything typed after it is parked; a new handshake delivers all of it', async () => {
    const s = await live();
    fakeServer.swallow = 1;
    s.ytext.insert(4, ' lost');
    s.ytext.insert(9, ' parked');
    expect(fakeServer.text(ROOM)).toBe('base'); // the fault: nobody receives either
    await pass(3000);
    expect(dials()).toBe(1);
    await pass(5000);
    expect(dials()).toBe(2);
    expect(fakeServer.text(ROOM)).toBe('base lost parked');
    expect(s.ytext.toString()).toBe('base lost parked');
    expect([s.unsent, s.pending, s.stopped]).toEqual([false, false, false]);
    await pass(600_000);
    expect(dials()).toBe(2);
  });

  it('shows "pending" until the server has it, also while it joins again', async () => {
    const s = await live();
    fakeServer.swallow = 2; // the update, and the first new handshake
    s.ytext.insert(4, ' lost');
    await pass(1000);
    expect(s.pending).toBe(false);
    await vi.waitUntil(async () => (await pass(100), s.pending), { timeout: 20_000, interval: 0 });
    for (let i = 0; i < 500 && s.unsent; i++) {
      expect(s.pending).toBe(true);
      await pass(100);
    }
    expect([s.unsent, s.pending, dials()]).toEqual([false, false, 3]);
    expect(fakeServer.text(ROOM)).toBe('base lost');
  });

  it('what others write in the meantime arrives, and is not written twice', async () => {
    const s = await live();
    fakeServer.swallow = 1;
    s.ytext.insert(4, ' lost');
    fakeServer.doc(ROOM).getText('content').insert(0, 'new ');
    await pass(20_000);
    expect(fakeServer.text(ROOM)).toBe('new base lost');
    expect(s.ytext.toString()).toBe('new base lost');
  });

  it('a server without a crdt_epoch, and two tabs: no rejoin, which would end in a conflict copy', async () => {
    const run = async () => {
      const s = await live();
      const tab = new Y.Doc(); // hands us its text directly (BroadcastChannel)
      Y.applyUpdate(tab, Y.encodeStateAsUpdate(s.ydoc));
      tab.getText('content').insert(0, 'tab ');
      fakeServer.swallow = 1; // ours; the server never had the other tab's either
      s.ytext.insert(4, ' lost');
      Y.applyUpdate(s.ydoc, Y.encodeStateAsUpdate(tab), s.provider);
      await pass(60_000);
      return s;
    };
    epoch = null;
    const a = await run();
    expect([dials(), a.lineageConflict, a.stopped, a.pending, a.ytext.toString()]).toEqual([1, null, false, true, 'tab base lost']);
    a.destroy();
    fakeServer.reset();
    fakeServer.seed(ROOM, 'base');
    epoch = 'e1';
    const b = await run();
    expect([dials(), b.lineageConflict, b.pending, fakeServer.text(ROOM)]).toEqual([2, null, false, 'tab base lost']);
  });

  it('typing without a pause does not put the check off beyond 10 s', async () => {
    const s = await live();
    fakeServer.swallow = 1;
    for (let t = 0; t < 40_000; t += 500) {
      s.ytext.insert(s.ytext.length, 'x');
      await pass(500);
      if (t === 9500) expect(probes).toBeGreaterThanOrEqual(1);
    }
    expect(dials()).toBe(2);
    await pass(5000);
    expect(fakeServer.text(ROOM)).toBe('base' + 'x'.repeat(80));
    expect(s.pending).toBe(false);
  });

  it('typing without a pause on a healthy socket: few checks, never "pending"', async () => {
    const s = await live();
    for (let t = 0; t < 60_000; t += 500) {
      s.ytext.insert(4, 'x');
      await pass(500);
      expect(s.pending).toBe(false);
    }
    expect([dials(), probes <= 8]).toEqual([1, true]);
  });
});

describe('who is in the note, after a new handshake', () => {
  const says = (a: Awareness, ids = [a.clientID]) => encodeAwarenessUpdate(a, ids);
  /** What the server sends when a socket goes: null, one clock up. */
  const left = (id: number, clock: number) => {
    const e = encoding.createEncoder();
    for (const n of [1, id, clock + 1]) encoding.writeVarUint(e, n);
    encoding.writeVarString(e, 'null');
    return encoding.toUint8Array(e);
  };

  it('the others see us again at once, although our departure was announced one clock above ours', async () => {
    const s = await live();
    const mine = s.provider.awareness;
    const other = new Awareness(new Y.Doc());
    applyAwarenessUpdate(other, says(mine), 'net');
    const clock = mine.meta.get(mine.clientID)!.clock;
    fakeServer.swallow = 1;
    s.ytext.insert(4, 'x');
    await pass(8000);
    expect(dials()).toBe(2);
    applyAwarenessUpdate(other, left(mine.clientID, clock), 'net');
    expect(other.getStates().has(mine.clientID)).toBe(false);
    applyAwarenessUpdate(other, says(mine), 'net');
    expect(other.getStates().get(mine.clientID)?.user).toMatchObject({ name: 'Ana' });
    other.destroy();
  });

  it('we see those who are there without waiting for them to move; who left stays away', async () => {
    const s = await live();
    const mine = s.provider.awareness;
    const [bia, leo] = [new Awareness(new Y.Doc()), new Awareness(new Y.Doc())];
    for (const [a, name] of [[bia, 'Bia'], [leo, 'Leo']] as const) {
      a.setLocalStateField('user', { name });
      applyAwarenessUpdate(mine, says(a), 'net');
    }
    const sent: number[][] = [];
    (s.provider as unknown as { ws: unknown }).ws = { bufferedAmount: 0, send: (d: Uint8Array) => sent.push([...d]) };
    applyAwarenessUpdate(mine, left(leo.clientID, leo.meta.get(leo.clientID)!.clock), 'net');
    // y-websocket takes the others off with the socket, and keeps their clocks.
    (s.provider as unknown as FakeProvider).on('connection-close', () => removeAwarenessStates(mine, [bia.clientID], s.provider));
    fakeServer.swallow = 1;
    s.ytext.insert(4, 'x');
    await pass(8000);
    expect([dials(), sent, s.peers.length]).toEqual([2, [[3]], 0]);
    applyAwarenessUpdate(mine, says(bia), 'net'); // the answer: who is there, same clock
    expect(s.peers.map((p) => p.name)).toEqual(['Bia']);
    for (const a of [bia, leo]) a.destroy();
  });
});

describe('never a flood', () => {
  it('a server that never takes it: a handful of handshakes, further and further apart', async () => {
    const s = await live();
    fakeServer.swallow = Infinity;
    s.ytext.insert(4, ' lost');
    await pass(60_000);
    expect(dials()).toBeLessThanOrEqual(5);
    await pass(3_540_000); // one hour
    const hour = dials();
    expect(hour).toBeLessThanOrEqual(18);
    expect(probes).toBeLessThan(500); // one every ~8 s
    expect([s.pending, s.ytext.toString()]).toEqual([true, 'base lost']);
    fakeServer.swallow = 0; // it still tries
    await pass(400_000);
    expect(fakeServer.text(ROOM)).toBe('base lost');
    expect(s.pending).toBe(false);
  });

  it('callers that ask many times a second do not hurry it', async () => {
    const s = await live();
    fakeServer.swallow = Infinity;
    s.ytext.insert(4, ' lost');
    for (let t = 0; t < 60_000; t += 150) {
      void s.confirmNow();
      await pass(150);
      if (t < STALL_MS - 300) expect(dials()).toBe(1);
    }
    expect(dials()).toBeLessThanOrEqual(5);
  });

  it('every update swallowed, every handshake fine: the wait still grows', async () => {
    const s = await live();
    for (let t = 0; t < 120_000; t += 2000) {
      if (!s.unsent) fakeServer.swallow = 1, s.ytext.insert(s.ytext.length, 'x');
      await pass(2000);
    }
    expect(dials()).toBeLessThanOrEqual(6);
  });

  it('the wait doubles from 10 s to 5 min, ±20 %', () => {
    expect([0, 1, 2, 5, 40].map((n) => backoffMs(10_000, n, 300_000, () => 0.5))).toEqual([10_000, 20_000, 40_000, 300_000, 300_000]);
    expect([backoffMs(10_000, 0, 300_000, () => 0), backoffMs(10_000, 0, 300_000, () => 1)]).toEqual([8000, 12_000]);
  });
});

describe('the server closes the socket over an update it could not take', () => {
  const refuse = (code: number) => (fakeServer.providers[0] as FakeProvider).serverClose(code);

  it('the wait doubles from 1 s to 15 s, and a socket that lives starts it over', async () => {
    const s = await live();
    // What y-websocket does by itself: 100 ms after every close.
    const p = fakeServer.providers[0] as FakeProvider;
    p.on('status', (e: { status: string }) => e.status === 'disconnected' && setTimeout(() => p.shouldConnect && p.open(), 100));
    s.ytext.insert(4, ' text');
    const gaps: number[] = [];
    for (let i = 0; i < 9; i++) {
      const n = dials();
      const t = Date.now();
      refuse(4500);
      expect([s.status, s.stopped]).toEqual(['disconnected', false]);
      while (dials() === n) await pass(100);
      gaps.push(Date.now() - t);
      await pass(20);
    }
    expect(gaps).toEqual([100, 1000, 2000, 4000, 8000, 15_000, 15_000, 15_000, 15_000]);
    await pass(61_000);
    expect([s.liveSynced, s.unsent]).toEqual([true, false]);
    const n = dials();
    refuse(1011);
    await pass(150);
    expect(dials()).toBe(n + 1);
    expect([0, 3, 30].map((k) => backoffMs(1000, k, 60_000, () => 0.5))).toEqual([1000, 8000, 60_000]);
    expect([0, 1].map((x) => backoffMs(1000, 0, 60_000, () => x))).toEqual([800, 1200]);
  });
});

describe('sockets that open and drop without a word (1006)', () => {
  const provider = () => fakeServer.providers[0] as FakeProvider;
  /** What y-websocket does by itself: 100 ms after every close. */
  const redials = () => provider().on('status', (e: { status: string }) => e.status === 'disconnected' && setTimeout(() => provider().shouldConnect && provider().open(), 100));
  /** Closes the socket; how long until the next dial. */
  const gap = async (code = 1006) => {
    const n = dials();
    const t = Date.now();
    provider().serverClose(code);
    while (dials() === n) await pass(100);
    await pass(20);
    return Date.now() - t - 20;
  };

  it('the first one is dialled at once, then 1 s doubling to 30 s', async () => {
    const s = await live();
    redials();
    const gaps: number[] = [];
    for (let i = 0; i < 8; i++) gaps.push(await gap());
    expect(gaps).toEqual([100, 1000, 2000, 4000, 8000, 16_000, 30_000, 30_000]);
    expect(s.stopped).toBe(false);
  });

  it('single drops, each after a while in sync, never wait', async () => {
    await live();
    redials();
    for (let i = 0; i < 6; i++) {
      await pass(10_000);
      expect(await gap()).toBe(100);
    }
  });

  it('a socket that stays open without getting in sync does not start the wait over', async () => {
    await live();
    redials();
    fakeServer.autoSync = false;
    await gap();
    await pass(25_000);
    expect(await gap()).toBe(1000);
    await pass(25_000);
    expect(await gap()).toBe(2000);
  });

  it('back online: dials at once, once, and the wait starts over', async () => {
    const s = await live();
    redials();
    for (let i = 0; i < 6; i++) await gap();
    const n = dials();
    provider().serverClose(1006);
    await pass(1000);
    expect(dials()).toBe(n);
    window.dispatchEvent(new Event('online'));
    window.dispatchEvent(new Event('online'));
    await pass(20);
    expect([dials(), s.liveSynced]).toEqual([n + 1, true]);
    await pass(60_000);
    expect(dials()).toBe(n + 1);
  });

  it.each([1011, 1008])('back online does not hurry a server that said no (%i)', async (code) => {
    await live();
    redials();
    if (code === 1011) await gap(code);
    const n = dials();
    provider().serverClose(code);
    window.dispatchEvent(new Event('online'));
    await pass(500);
    expect(dials()).toBe(n);
  });

  it('back online after the server said no in this series: the wait stays; after a calm time it does not', async () => {
    await live();
    redials();
    await gap(1011);
    await gap(1006); // 1 s
    let n = dials();
    provider().serverClose(1006); // 2 s
    window.dispatchEvent(new Event('online'));
    await pass(1500);
    expect(dials()).toBe(n);
    await pass(1000 + 10_000);
    for (let i = 0; i < 4; i++) await gap(1006);
    n = dials();
    provider().serverClose(1006);
    window.dispatchEvent(new Event('online'));
    await pass(20);
    expect(dials()).toBe(n + 1);
  });

  it('a socket that opened by other means ends the wait: nothing is dialled over it', async () => {
    const s = await live();
    redials();
    for (let i = 0; i < 4; i++) await gap();
    provider().serverClose(1006);
    provider().reconnect();
    await pass(20);
    const n = dials();
    for (let t = 0; t < 40_000; t += 500) {
      await pass(500);
      expect(s.status).toBe('connected');
    }
    window.dispatchEvent(new Event('online'));
    await pass(1000);
    expect(dials()).toBe(n);
  });

  it('wiped while it waits: neither the wait nor the network brings it back', async () => {
    const s = await live();
    redials();
    for (let i = 0; i < 4; i++) await gap();
    const n = dials();
    provider().serverClose(1006);
    (s as unknown as { onWiped(): void }).onWiped();
    window.dispatchEvent(new Event('online'));
    await pass(120_000);
    expect([dials(), s.status, s.rejoin]).toEqual([n, 'closed', true]);
  });

  it('a session that is closed while it waits does not dial again', async () => {
    const s = await live();
    redials();
    for (let i = 0; i < 4; i++) await gap();
    const n = dials();
    provider().serverClose(1006);
    s.destroy();
    window.dispatchEvent(new Event('online'));
    await pass(120_000);
    expect(dials()).toBe(n);
  });
});

describe('"saved" is only said once the server has the edits', () => {
  it('a new socket is no proof: pending until the server says it has them', async () => {
    const s = await live();
    const p = fakeServer.providers[0] as FakeProvider;
    p.serverClose(1006);
    s.ytext.insert(4, ' offline');
    expect(s.pending).toBe(true);
    fakeServer.swallow = 1; // the handshake's answer is late or lost
    p.reconnect();
    expect([s.unsent, s.pending]).toEqual([true, true]);
    await pass(20);
    expect([s.liveSynced, s.unsent, s.pending]).toEqual([true, true, true]);
    for (let i = 0; i < 300 && s.unsent; i++) {
      expect(s.pending).toBe(true);
      await pass(100);
    }
    expect([s.unsent, s.pending, fakeServer.text(ROOM)]).toEqual([false, false, 'base offline']);
  });

  it('an ordinary reconnect says "saved" as soon as the server answers', async () => {
    const s = await live();
    const p = fakeServer.providers[0] as FakeProvider;
    p.serverClose(1006);
    s.ytext.insert(4, ' offline');
    p.reconnect();
    await pass(20);
    expect([s.liveSynced, s.unsent, s.pending]).toEqual([true, false, false]);
  });

  it('no answer (a network that went silent): pending 4 s after the question, also while typing', async () => {
    for (const typing of [false, true]) {
      let silent = false;
      const s = await live(undefined, {}, () => (silent ? new Promise<never>(() => {}) : probe()));
      silent = true;
      const t = Date.now();
      s.ytext.insert(4, 'x');
      while (!s.pending && Date.now() - t < 60_000) {
        await pass(500);
        if (typing) s.ytext.insert(4, 'x');
      }
      expect(Date.now() - t).toBe(typing ? 14_000 : 5500);
      expect(s.status).toBe('connected');
      s.destroy();
    }
  });

  it('the server cannot store it (503): pending from the first question on, saved once it can', async () => {
    let down = true;
    const s = await live(undefined, {}, async () => {
      if (down) throw new ApiError(503, { error: 'not_stored' });
      return probe();
    });
    s.ytext.insert(4, 'x');
    await pass(1400);
    expect(s.pending).toBe(false);
    await pass(200);
    expect(s.pending).toBe(true);
    down = false;
    await pass(5000);
    expect([s.pending, s.unsent, dials()]).toEqual([false, false, 1]);
  });

  it('a slow answer: pending until it comes; one within 4 s changes nothing', async () => {
    for (const [ms, shown] of [[3500, false], [9000, true]] as const) {
      const s = await live(undefined, {}, async () => {
        const a = await probe();
        await new Promise((r) => setTimeout(r, ms));
        return a;
      });
      await pass(10_000);
      s.ytext.insert(s.ytext.length, 'x');
      let seen = false;
      for (let t = 0; t < 12_000; t += 100) {
        await pass(100);
        seen ||= s.pending;
      }
      expect([seen, s.pending, s.unsent, dials()]).toEqual([shown, false, false, 1]);
      s.destroy();
      fakeServer.reset();
      fakeServer.seed(ROOM, 'base');
    }
  });
});

describe('a healthy socket is left alone', () => {
  it('a probe that fails says nothing about the socket; it goes on asking, slowly', async () => {
    const s = await live();
    probeDown = true;
    s.ytext.insert(4, ' sent');
    await pass(300_000);
    expect([dials(), s.pending]).toEqual([1, true]);
    expect(probes).toBeLessThan(40);
    probeDown = false;
    await pass(11_000);
    expect([dials(), s.pending, s.unsent]).toEqual([1, false, false]);
  });

  it('typing while the server is asked is not a missing edit', async () => {
    let s!: EditorSession;
    s = await live(undefined, {}, async () => {
      const a = answer(fakeServer.doc(ROOM));
      if (s && s.ytext.length < 200) s.ytext.insert(4, 'x'); // after the answer was made
      return a;
    });
    s.ytext.insert(4, 'x');
    for (let t = 0; t < 30_000; t += 500) {
      void s.confirmNow();
      await pass(500);
    }
    expect(dials()).toBe(1);
  });

  it('a long text still on its way is waited for', async () => {
    const s = await live();
    (s.provider as unknown as { ws: unknown }).ws = { bufferedAmount: 5_000_000 };
    fakeServer.swallow = 1;
    s.ytext.insert(4, ' lost');
    await pass(60_000);
    expect(dials()).toBe(1);
    (s.provider as unknown as { ws: unknown }).ws = { bufferedAmount: 0 };
    await pass(40_000);
    expect(dials()).toBe(2);
    expect(fakeServer.text(ROOM)).toBe('base lost');
  });
});

describe('closing with a swallowed update', () => {
  it('no storage: the pool holds the session until the server has the text', async () => {
    const pool = new SessionPool<EditorSession>(0);
    const s = pool.acquire('v1', 'n1', () => make());
    open.push(s);
    await pass(10);
    fakeServer.swallow = 3; // the update and two handshakes
    s.ytext.insert(4, ' lost');
    pool.release(s);
    await pass(5000);
    expect([s.isDestroyed, s.atRisk, pool.losesOnClose]).toEqual([false, true, true]);
    await pass(120_000);
    expect(fakeServer.text(ROOM)).toBe('base lost');
    expect([s.isDestroyed, pool.atRisk]).toEqual([true, false]);
  });

  it('with storage: the text is kept as unsent on the device, and sent on the next open', async () => {
    vi.useRealTimers(); // IndexedDB
    const store = new OfflineStore(new IDBFactory());
    const s = make(store);
    open.push(s);
    await s.whenSynced();
    fakeServer.swallow = 1;
    s.ytext.insert(4, ' lost');
    await s.persistence!.flush();
    s.destroy();
    const rec = await store.loadReplica(KEY, false);
    expect([rec!.text, rec!.dirty]).toEqual(['base lost', true]);
    const again = make(store, { offline: { store, key: KEY, initial: rec, lineage: { epoch }, probe, win: null } });
    open.push(again);
    await vi.waitFor(() => expect(again.unsent).toBe(false), { timeout: 4000 });
    expect(fakeServer.text(ROOM)).toBe('base lost');
  });
});

// The provider the app uses, against a socket that speaks the protocol.
describe('with the real y-websocket provider', () => {
  /** `closes`: the server ends the socket over an update instead of dropping it. */
  const world = (closes = false) => {
    const w = { swallow: 0, asked: 0, code: 4500, lag: 1, drop: false };
    const server = new Y.Doc();
    server.getText('content').insert(0, 'base');
    const sockets: { readyState: number }[] = [];
    class Socket {
      static readonly OPEN = 1;
      readonly OPEN = 1;
      readyState = 0;
      bufferedAmount = 0;
      binaryType = 'arraybuffer';
      onopen: (() => void) | null = null;
      onmessage: ((e: { data: ArrayBuffer }) => void) | null = null;
      onclose: ((e: { code: number }) => void) | null = null;
      onerror = null;
      constructor() {
        sockets.push(this);
        setTimeout(() => {
          this.readyState = 1;
          this.onopen?.();
          const e = encoding.createEncoder();
          encoding.writeVarUint(e, 0);
          syncProtocol.writeSyncStep1(e, server);
          this.push(e);
          if (w.drop) setTimeout(() => { this.readyState = 3; this.onclose?.({ code: 1006 }); }, 20);
        }, 1);
      }
      private push(e: encoding.Encoder): void {
        const u = encoding.toUint8Array(e);
        setTimeout(() => this.readyState === 1 && this.onmessage?.({ data: u.slice().buffer as ArrayBuffer }), 1);
      }
      send(data: Uint8Array): void {
        const d = decoding.createDecoder(data);
        const type = decoding.readVarUint(d);
        if (type === 3) w.asked++;
        if (type !== 0) return;
        if (decoding.peekVarUint(d) !== 0 && w.swallow > 0) {
          w.swallow--;
          if (closes) this.readyState = 3, setTimeout(() => this.onclose?.({ code: w.code }), w.lag);
          return;
        }
        const e = encoding.createEncoder();
        encoding.writeVarUint(e, 0);
        syncProtocol.readSyncMessage(d, e, server, this);
        if (encoding.length(e) > 1) this.push(e);
      }
      close(): void {
        this.readyState = 3;
        setTimeout(() => this.onclose?.({ code: 1005 }), 1);
      }
    }
    return { w, server, sockets, open: (o: Partial<EditorSessionOptions> = {}, ask = async () => answer(server)) => live(undefined, { providerFactory: undefined, WebSocketImpl: Socket as unknown as typeof WebSocket, ...o }, ask) };
  };

  it('drops the old socket, dials once more and resends what is missing', async () => {
    const { w, server, sockets, open: join } = world();
    const s = await join();
    w.swallow = 1;
    s.ytext.insert(4, ' lost');
    s.ytext.insert(9, ' parked');
    await pass(1000);
    expect(server.getText('content').toString()).toBe('base');
    await pass(9000);
    expect(server.getText('content').toString()).toBe('base lost parked');
    expect(sockets.map((x) => x.readyState)).toEqual([3, 1]);
    expect([s.status, s.unsent, s.pending]).toEqual(['connected', false, false]);
    await pass(120_000);
    expect(sockets.length).toBe(2);
    expect(w.asked).toBe(2); // who is here, once per socket
  });

  it('a socket that is closed every time: no flood, and the text gets there in the end', async () => {
    const { w, server, sockets, open: join } = world(true);
    const s = await join();
    w.swallow = Infinity;
    s.ytext.insert(4, ' lost');
    await pass(60_000);
    expect(sockets.length).toBeLessThanOrEqual(8);
    expect([s.stopped, s.pending]).toEqual([false, true]);
    await pass(3_540_000);
    expect(sockets.length).toBeLessThanOrEqual(310); // one in 12 to 18 s
    w.swallow = 0;
    await pass(75_000);
    expect(server.getText('content').toString()).toBe('base lost');
    expect([s.liveSynced, s.pending]).toEqual([true, false]);
  });

  it('closed over every update (1011): "pending" all the time, no "saved" in between', async () => {
    const { w, server, open: join } = world(true);
    const s = await join();
    w.code = 1011;
    w.lag = 200; // the socket looks healthy that long
    w.swallow = 6;
    s.ytext.insert(4, ' lost');
    await pass(210); // the first close
    for (let i = 0; i < 20_000 && s.unsent; i++) {
      expect(s.pending).toBe(true);
      await pass(5);
    }
    expect([s.pending, server.getText('content').toString()]).toEqual([false, 'base lost']);
  });

  it('opened and dropped every time: a handful of sockets in 45 s, and back when it stops', async () => {
    const { w, sockets, open: join } = world();
    const s = await join();
    w.drop = true;
    (sockets[0] as unknown as { onclose(e: { code: number }): void }).onclose({ code: 1006 });
    await pass(45_000);
    expect(sockets.length).toBeLessThanOrEqual(8);
    expect(sockets.length).toBeGreaterThan(4);
    w.drop = false;
    await pass(37_000);
    expect(s.liveSynced).toBe(true);
  });

  /** The app's own REST client, over a connection that can go dead: what was
   *  asked meanwhile is never answered, also once the network is back. */
  const rest = (server: Y.Doc) => {
    const r = { dead: null as RegExp | null, asked: 0 };
    const fetch = (u: unknown, init?: RequestInit) => {
      if (r.dead?.test(String(u))) {
        r.asked++;
        return new Promise<Response>((_, no) => init?.signal?.addEventListener('abort', () => no(new DOMException('aborted', 'AbortError'))));
      }
      const sv = btoa(String.fromCharCode(...Y.encodeStateVector(server)));
      const body = { id: 'n1', crdt_epoch: 'e1', ticket: 't', state_vector: sv, vector_clock: sv, text: server.getText('content').toString() };
      return Promise.resolve(new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } }));
    };
    const c = new ApiClient({ serverUrl: SERVER, getToken: () => 'tk', fetch: fetch as typeof globalThis.fetch });
    const ask = makeServerProbe({ snapshot: () => c.getNoteSnapshot('v1', 'n1'), stateVector: () => c.getNoteStateVector('v1', 'n1'), note: () => c.getNote('v1', 'n1') });
    return { r, ask, fetchTicket: () => c.createNoteWsTicket('v1', 'n1') };
  };

  it.each([['the check before the dial', /snapshot/], ['the note itself', /notes\/n1$/], ['the ticket', /ws-ticket/]])('%s is never answered: given up after 15 s and dialled again, never taken for an answer', async (_n, dead) => {
    const { server, sockets, open: join } = world();
    const { r, ask, fetchTicket } = rest(server);
    const s = await join({ fetchTicket }, ask as never);
    r.dead = dead;
    (sockets[0] as unknown as { onclose(e: { code: number }): void }).onclose({ code: 1006 });
    s.ytext.insert(4, ' offline');
    await pass(1000);
    r.dead = null;
    await pass(13_000);
    expect([r.asked, sockets.length, s.liveSynced]).toEqual([1, 1, false]);
    await pass(3000);
    expect([sockets.length, s.liveSynced, s.unsent, s.pending]).toEqual([2, true, false, false]);
    expect([s.stopped, s.lineageConflict, s.persistence!.lineage.epoch]).toEqual([false, null, 'e1']);
    expect(server.getText('content').toString()).toBe('base offline');
  });

  it('a confirmation that is never answered while live: asked again after 15 s, on the same socket', async () => {
    const { server, sockets, open: join } = world();
    const { r, ask, fetchTicket } = rest(server);
    const s = await join({ fetchTicket }, ask as never);
    r.dead = /state-vector/;
    s.ytext.insert(4, ' text');
    await pass(2000);
    r.dead = null;
    await pass(14_000);
    expect([r.asked, s.pending]).toEqual([1, true]);
    await pass(3000);
    expect([s.pending, s.unsent, sockets.length]).toEqual([false, false, 1]);
  });
});
