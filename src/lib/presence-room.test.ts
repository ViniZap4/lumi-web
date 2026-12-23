// @vitest-environment jsdom
// A note's room without its text: it can only ever say who is there.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate } from 'y-protocols/awareness';
import * as Y from 'yjs';
import { PresenceRoom, awarenessFrame, awarenessOf, type PresenceRoomOptions } from './presence-room.ts';

class FakeWS {
  static all: FakeWS[] = [];
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  readyState = 0;
  binaryType = '';
  sent: Uint8Array[] = [];
  onopen: ((e: unknown) => void) | null = null;
  onmessage: ((e: { data: ArrayBuffer }) => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  constructor(readonly url: string) {
    FakeWS.all.push(this);
  }
  addEventListener(): void {}
  removeEventListener(): void {}
  send(b: Uint8Array): void {
    this.sent.push(new Uint8Array(b));
  }
  open(): void {
    this.readyState = 1;
    this.onopen?.({});
  }
  get(b: Uint8Array): void {
    this.onmessage?.({ data: new Uint8Array(b).buffer });
  }
  close(code = 1000): void {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.onclose?.({ code });
  }
}

const rooms: PresenceRoom[] = [];
const auth = vi.fn();
let tickets = 0;
function join(o: Partial<PresenceRoomOptions> = {}): PresenceRoom {
  const r = new PresenceRoom({
    serverUrl: 'https://s.test',
    vaultID: 'v1',
    noteID: 'n1',
    user: { id: 'u1', username: 'ana@example.org', display_name: 'Ana' } as PresenceRoomOptions['user'],
    readOnly: false,
    fetchTicket: async () => ({ ticket: `t${++tickets}`, expires_at: new Date(Date.now() + 60_000).toISOString() }) as never,
    getToken: () => 'tok',
    onAuthFailure: auth,
    WebSocketImpl: FakeWS as unknown as typeof WebSocket,
    random: () => 0.5,
    ...o,
  });
  rooms.push(r);
  return r;
}
const settle = () => vi.advanceTimersByTimeAsync(0);
const last = () => FakeWS.all[FakeWS.all.length - 1]!;
function other(at: unknown = undefined): Awareness {
  const a = new Awareness(new Y.Doc());
  a.setLocalState({ user: { name: 'Bia', color: '#9ece6a' }, at });
  return a;
}
const say = (a: Awareness) => awarenessFrame(encodeAwarenessUpdate(a, [a.clientID]));

beforeEach(() => {
  vi.useFakeTimers({ now: 1_000_000 });
  FakeWS.all = [];
  tickets = 0;
  auth.mockReset();
});
afterEach(() => {
  for (const r of rooms.splice(0)) r.destroy();
  vi.useRealTimers();
});

describe('PresenceRoom', () => {
  it('frames are the ones of the protocol, long ones too', () => {
    for (const n of [0, 1, 127, 128, 300, 20_000]) {
      const u = new Uint8Array(n).fill(7);
      expect(awarenessOf(awarenessFrame(u))).toEqual(u);
    }
    expect(awarenessOf(new Uint8Array([1, 200, 1, 1]))).toBeNull();
    expect(awarenessOf(new Uint8Array([1, 255, 255, 255, 255, 255, 255]))).toBeNull();
  });

  it('TestPresenceRoom_NeverWrites: whatever comes in, only awareness and the question go out', async () => {
    const r = join();
    await settle();
    const ws = last();
    ws.open();
    const doc = new Y.Doc();
    doc.getText('content').insert(0, 'secret');
    const up = Y.encodeStateAsUpdate(doc);
    ws.get(new Uint8Array([0, 0, 1, 0])); // SyncStep1: asks for our text
    ws.get(new Uint8Array([0, 1, up.length, ...up]));
    ws.get(new Uint8Array([0, 2, up.length, ...up]));
    ws.get(new Uint8Array([9, 9, 9]));
    ws.get(new Uint8Array([]));
    ws.get(new Uint8Array([1, 3, 255, 255, 255]));
    r.awareness.setLocalStateField('at', { v: 'project' });
    await settle();
    expect(ws.sent.length).toBeGreaterThan(1);
    for (const f of ws.sent) expect(f[0] === 1 || (f[0] === 3 && f.length === 1)).toBe(true);
  });

  it('sees the others and is seen by them; what they say is not sent back', async () => {
    const r = join();
    await settle();
    const ws = last();
    ws.open();
    const bia = other({ v: 'project', issue: 'x' });
    const n = ws.sent.length;
    ws.get(say(bia));
    expect(r.awareness.getStates().get(bia.clientID)).toMatchObject({ at: { issue: 'x' } });
    expect(ws.sent.length).toBe(n);
    for (const f of ws.sent) {
      const u = awarenessOf(f);
      if (u) applyAwarenessUpdate(bia, u, 'ws');
    }
    expect((bia.getStates().get(r.awareness.clientID) as { user: { name: string } }).user.name).toBe('Ana');
  });

  it('TestPresenceRoom_ReaderSaysNothing', async () => {
    const r = join({ readOnly: true });
    await settle();
    last().open();
    r.awareness.setLocalStateField('at', { v: 'project' });
    expect(last().sent.map((f) => f[0])).toEqual([3]);
    const bia = other();
    last().get(say(bia));
    expect(r.awareness.getStates().has(bia.clientID)).toBe(true);
  });

  it('a new ticket for each dial, and nobody is seen while the line is down', async () => {
    const r = join();
    await settle();
    last().open();
    const bia = other();
    last().get(say(bia));
    const before = r.awareness.meta.get(r.awareness.clientID)!.clock;
    const first = last();
    first.close(1006);
    expect(r.awareness.getStates().has(bia.clientID)).toBe(false);
    // The server told the others that we left with a clock one above ours.
    expect(r.awareness.meta.get(r.awareness.clientID)!.clock).toBeGreaterThanOrEqual(before + 2);
    await vi.advanceTimersByTimeAsync(200);
    expect(FakeWS.all.length).toBe(2);
    expect(last().url).not.toBe(first.url);
    last().open();
    last().get(say(bia));
    expect(r.awareness.getStates().has(bia.clientID)).toBe(true);
  });

  it.each([4403, 4404, 4410])('TestPresenceRoom_FinalCodes: %i ends it', async (code) => {
    const r = join();
    await settle();
    last().open();
    last().close(code);
    await vi.advanceTimersByTimeAsync(300_000);
    expect(r.stopped).toBe(true);
    expect(FakeWS.all.length).toBe(1);
    expect(auth).not.toHaveBeenCalled();
  });

  it('4401: once more with a new ticket, then it asks to sign in', async () => {
    const r = join();
    await settle();
    last().open();
    last().close(4401);
    await vi.advanceTimersByTimeAsync(200);
    expect(FakeWS.all.length).toBe(2);
    last().open();
    last().close(4401);
    await vi.advanceTimersByTimeAsync(300_000);
    expect(FakeWS.all.length).toBe(2);
    expect(r.stopped).toBe(true);
    expect(auth).toHaveBeenCalledTimes(1);
  });

  it('too many sockets (1008): half a minute at least before the next dial', async () => {
    join();
    await settle();
    last().open();
    last().close(1008);
    await vi.advanceTimersByTimeAsync(29_000);
    expect(FakeWS.all.length).toBe(1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(FakeWS.all.length).toBe(2);
  });

  it('leaving is told, and nothing dials after it', async () => {
    const r = join();
    await settle();
    const ws = last();
    ws.open();
    const bia = other();
    for (const f of ws.sent) if (f[0] === 1) applyAwarenessUpdate(bia, awarenessOf(f)!, 'ws');
    const id = r.awareness.clientID;
    expect(bia.getStates().has(id)).toBe(true);
    const n = ws.sent.length;
    r.destroy();
    for (const f of ws.sent.slice(n)) applyAwarenessUpdate(bia, awarenessOf(f)!, 'ws');
    expect(bia.getStates().has(id)).toBe(false);
    await vi.advanceTimersByTimeAsync(300_000);
    expect(FakeWS.all.length).toBe(1);
  });
});
