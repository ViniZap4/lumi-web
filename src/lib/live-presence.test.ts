// @vitest-environment jsdom
// Presence inside canvases, boards and projects (CRDT protocol §4.5, `at`).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate } from 'y-protocols/awareness';
import { DIM_MS, PeerClock, SLOW_MS, TAG_MS, fastMs, issueRef, occurrenceRefs, parseAt, peersAt, publishAt, quietEcho, selOf, takeAt, timing, watchPeers, type LiveAt, type LiveAwareness, type LivePeer, type LiveProvider } from './live-presence.ts';
import { hash } from './ops/core.ts';
import { IDLE_MS, LABEL_HOLD_MS, peerTiming } from './remote-presence.ts';

const made: Awareness[] = [];
function room(user: Record<string, unknown> | null = { name: 'Ana', color: '#7aa2f7' }): Awareness & LiveAwareness {
  const a = new Awareness(new Y.Doc());
  a.setLocalState(user ? { user } : null);
  made.push(a);
  return a as Awareness & LiveAwareness;
}
const relay = (from: Awareness, to: Awareness): void => applyAwarenessUpdate(to, encodeAwarenessUpdate(from, [from.clientID]), 'ws');
const canvas = (o: Record<string, unknown> = {}): LiveAt => ({ v: 'canvas', ...o }) as LiveAt;
const at = (a: Awareness): unknown => a.getLocalState()?.at;
let vis: 'visible' | 'hidden' = 'visible';
function setVisibility(v: typeof vis): void {
  vis = v;
  document.dispatchEvent(new Event('visibilitychange'));
}

beforeEach(() => {
  vis = 'visible';
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => vis);
  vi.useFakeTimers({ now: 1_000_000 });
});
afterEach(() => {
  for (const a of made.splice(0)) a.destroy();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('parseAt: hostile input', () => {
  it('takes the shapes of the contract', () => {
    const all = [
      { v: 'canvas', x: 120.5, y: -40, sel: ['n1'], drag: { ids: ['n1'], dx: 30, dy: 12, done: true }, link: { from: 'n1', side: 'left' }, edit: 'n1' },
      { v: 'canvas', drag: { ids: ['n1'], dx: 0, dy: 0, dw: 20, dh: -20 } },
      { v: 'board', card: 'c:0', drag: { card: 'c:0', col: 'l:0', before: 'd:1', done: true }, edit: true },
      { v: 'project', view: 'board', issue: 'r', drag: { issue: 'r', col: 'doing' }, edit: true },
    ];
    for (const a of all) expect(parseAt(a)).toEqual(a);
  });
  it('not an object, or an unknown v: nothing', () => {
    for (const bad of [undefined, null, 1, 'canvas', [], ['canvas'], {}, { v: 'map' }, { v: ['canvas'] }, { v: '__proto__' }, { x: 1, y: 1 }]) expect(parseAt(bad)).toBeNull();
  });
  it('numbers are finite and within 1e7, a pointer has both', () => {
    for (const x of [NaN, Infinity, -Infinity, 1e8, '5', null, {}, true]) {
      expect(parseAt({ v: 'canvas', x, y: 1 })).toEqual({ v: 'canvas' });
      expect(parseAt({ v: 'canvas', drag: { ids: ['a'], dx: x, dy: 1 } })).toEqual({ v: 'canvas' });
    }
    expect(parseAt({ v: 'canvas', drag: { ids: ['a'], dx: 1, dy: 1, dw: Infinity, dh: 1, done: 1 } })).toEqual({ v: 'canvas', drag: { ids: ['a'], dx: 1, dy: 1 } });
  });
  it('strings of at most 128, longer ones dropped and not cut, at most 50 ids, each once', () => {
    const long = 'x'.repeat(129);
    expect(parseAt({ v: 'canvas', edit: 'x'.repeat(128) })).toEqual({ v: 'canvas', edit: 'x'.repeat(128) });
    expect(parseAt({ v: 'canvas', sel: [long, 5, null, '', 'a', 'a', {}], edit: long })).toEqual({ v: 'canvas', sel: ['a'] });
    expect((parseAt({ v: 'canvas', sel: Array.from({ length: 9999 }, (_, i) => 'n' + i) }) as { sel: string[] }).sel).toHaveLength(50);
    expect(parseAt({ v: 'board', card: long, drag: { card: 'c', col: long }, edit: 'yes' })).toEqual({ v: 'board' });
    expect(parseAt({ v: 'board', drag: { card: 'c', col: 'l', before: long, done: 'yes' } })).toEqual({ v: 'board', drag: { card: 'c', col: 'l' } });
    expect(parseAt({ v: 'canvas', link: { from: 'a', side: 'up' } })).toEqual({ v: 'canvas' });
  });
  it('carries nothing over that is not in the contract, a saved view has no name', () => {
    expect(parseAt({ v: 'project', view: 'Demissões 2027', title: 'secret', html: '<b>', issue: { toString: 1 } })).toEqual({ v: 'project' });
  });
});

describe('publishAt', () => {
  const others = (n: number, a: Awareness): void => {
    for (let i = 0; i < n; i++) relay(room(), a);
  };
  it('the first at once, then one per 50, 100 or 250 ms by the people here, the latest wins', () => {
    for (const [n, ms] of [[0, 50], [4, 50], [5, 100], [10, 100], [11, 250]] as const) {
      expect(fastMs(n)).toBe(ms);
      const a = room();
      others(n, a);
      const set = vi.spyOn(a, 'setLocalStateField');
      for (let i = 0; i < 200; i++) {
        publishAt(a, canvas({ x: i, y: 0 }));
        vi.advanceTimersByTime(5);
      }
      vi.advanceTimersByTime(ms);
      expect(set.mock.calls.length).toBeLessThanOrEqual(1000 / ms + 1);
      expect(set.mock.calls.length).toBeGreaterThanOrEqual(1000 / ms - 1);
      expect(at(a)).toEqual({ v: 'canvas', x: 199, y: 0 });
    }
  });
  it('one per 100 ms for the rest', () => {
    const a = room();
    publishAt(a, canvas({ sel: ['a'] }));
    publishAt(a, canvas({ sel: ['b'] }));
    vi.advanceTimersByTime(SLOW_MS - 1);
    expect(at(a)).toEqual({ v: 'canvas', sel: ['a'] });
    vi.advanceTimersByTime(1);
    expect(at(a)).toEqual({ v: 'canvas', sel: ['b'] });
  });
  it('sends nothing when nothing changed', () => {
    const a = room();
    publishAt(a, canvas({ sel: ['a'] }));
    const set = vi.spyOn(a, 'setLocalStateField');
    for (let i = 0; i < 5; i++) {
      publishAt(a, canvas({ sel: ['a'] }));
      vi.advanceTimersByTime(200);
    }
    expect(set).not.toHaveBeenCalled();
  });
  it('a drop, a drag that ended and a closed view are told at once', () => {
    const a = room();
    const drag = { ids: ['a'], dx: 1, dy: 1 };
    publishAt(a, canvas({ x: 1, y: 1, drag }));
    publishAt(a, canvas({ x: 1, y: 1, drag: { ...drag, dx: 9, done: true } }));
    expect(at(a)).toEqual({ v: 'canvas', x: 1, y: 1, drag: { ...drag, dx: 9, done: true } });
    publishAt(a, canvas({ x: 1, y: 1 }));
    expect(at(a)).toEqual({ v: 'canvas', x: 1, y: 1 });
    publishAt(a, null);
    expect(at(a)).toBeNull();
  });
  it('a pending update never comes after the view closed', () => {
    const a = room();
    publishAt(a, canvas({ x: 1, y: 1 }));
    publishAt(a, canvas({ x: 2, y: 2 }));
    publishAt(a, null);
    vi.advanceTimersByTime(1000);
    expect(at(a)).toBeNull();
  });
  it('a hidden tab: pointer, drag and edit go, nothing is sent until it is seen again', () => {
    const a = room();
    publishAt(a, canvas({ x: 1, y: 1, sel: ['a'], drag: { ids: ['a'], dx: 1, dy: 1 }, edit: 'a' }));
    setVisibility('hidden');
    expect(at(a)).toEqual({ v: 'canvas', sel: ['a'] });
    const set = vi.spyOn(a, 'setLocalStateField');
    publishAt(a, canvas({ x: 4, y: 4, sel: ['a'], edit: 'a' }));
    vi.advanceTimersByTime(1000);
    expect(set).not.toHaveBeenCalled();
    publishAt(a, canvas({ x: 5, y: 5, sel: ['b'] })); // `a` is not so any more
    vi.advanceTimersByTime(1000);
    expect(at(a)).toEqual({ v: 'canvas' });
    setVisibility('visible');
    expect(at(a)).toEqual({ v: 'canvas', x: 5, y: 5, sel: ['b'] });
    setVisibility('hidden');
    publishAt(a, null);
    expect(at(a)).toBeNull();
  });
  it('a hidden tab: an issue that was closed is not named any more, a new one waits', () => {
    const a = room();
    publishAt(a, { v: 'project', view: 'board', issue: 'x' });
    setVisibility('hidden');
    publishAt(a, { v: 'project', view: 'issues', issue: 'y' });
    vi.advanceTimersByTime(1000);
    expect(at(a)).toEqual({ v: 'project' });
    setVisibility('visible');
    expect(at(a)).toEqual({ v: 'project', view: 'issues', issue: 'y' });
  });
  it('one decimal, and no selection beside a drag of the same blocks', () => {
    const a = room();
    publishAt(a, canvas({ x: 1.23456, y: 2, sel: ['a'], drag: { ids: ['a'], dx: 0.16, dy: 3 } }));
    expect(at(a)).toEqual({ v: 'canvas', x: 1.2, y: 2, drag: { ids: ['a'], dx: 0.2, dy: 3 } });
    expect(selOf({ v: 'canvas', drag: { ids: ['a'], dx: 0, dy: 0 } })).toEqual(['a']);
    expect(selOf({ v: 'canvas', sel: ['b'], drag: { ids: ['a'], dx: 0, dy: 0 } })).toEqual(['b']);
  });
  it('another pane takes over in a drag: pointer, drag and edit go at once, nothing waiting comes after', () => {
    const a = room();
    const [one, two] = [{}, {}];
    takeAt(a, one);
    publishAt(a, canvas({ x: 1, y: 1, sel: ['b'], drag: { ids: ['a'], dx: 1, dy: 1 }, edit: 'a' }), one);
    publishAt(a, canvas({ x: 2, y: 2, sel: ['b'], drag: { ids: ['a'], dx: 2, dy: 1 } }), one);
    takeAt(a, two);
    expect(at(a)).toEqual({ v: 'canvas', sel: ['b'] });
    vi.advanceTimersByTime(1000);
    expect(at(a)).toEqual({ v: 'canvas', sel: ['b'] });
    // The first closes before the second said anything: it takes its own away.
    publishAt(a, null, one);
    expect(at(a)).toBeNull();
  });
  it('listens to the tab only while there is something to say, and never for a reader', () => {
    const add = vi.spyOn(document, 'addEventListener');
    const remove = vi.spyOn(document, 'removeEventListener');
    const reader = room(null);
    publishAt(reader, canvas({ x: 1, y: 1 }));
    expect(add).not.toHaveBeenCalled();
    const a = room();
    const [one, two] = [{}, {}];
    publishAt(a, canvas({ sel: ['a'] }), one);
    takeAt(a, two);
    publishAt(a, null, one);
    expect([add.mock.calls.length, remove.mock.calls.length]).toEqual([1, 1]);
  });
  it('a reader publishes null and still sees the others', () => {
    const reader = room(null);
    const ana = room();
    publishAt(reader, canvas({ x: 1, y: 1 }));
    vi.advanceTimersByTime(1000);
    expect(reader.getLocalState()).toBeNull();
    publishAt(ana, canvas({ x: 3, y: 4 }));
    relay(ana, reader);
    expect(peersAt(reader).map((p) => p.at)).toEqual([{ v: 'canvas', x: 3, y: 4 }]);
  });
  it('two panes of one note: the one used last speaks, the other cannot take it away', () => {
    const a = room();
    const [one, two] = [{}, {}];
    takeAt(a, one);
    publishAt(a, canvas({ sel: ['a'] }), one);
    vi.advanceTimersByTime(200);
    publishAt(a, canvas({ sel: ['x'] }), two); // not used: not heard
    expect(at(a)).toEqual({ v: 'canvas', sel: ['a'] });
    takeAt(a, two);
    publishAt(a, canvas({ sel: ['b'] }), two);
    publishAt(a, null, one);
    vi.advanceTimersByTime(200);
    expect(at(a)).toEqual({ v: 'canvas', sel: ['b'] });
    publishAt(a, null, two);
    expect(at(a)).toBeNull();
    publishAt(a, canvas({ sel: ['a'] }), one);
    vi.advanceTimersByTime(200);
    expect(at(a)).toEqual({ v: 'canvas', sel: ['a'] });
  });
  it('writes nothing into the Y.Doc and leaves `user` alone', () => {
    const a = room();
    const doc = (a as unknown as { doc: Y.Doc }).doc;
    const update = vi.fn();
    doc.on('update', update);
    publishAt(a, canvas({ x: 1, y: 1 }));
    publishAt(a, null);
    expect(update).not.toHaveBeenCalled();
    expect(a.getLocalState()?.user).toEqual({ name: 'Ana', color: '#7aa2f7' });
  });
});

describe('peersAt / watchPeers', () => {
  it('names and colours are cleaned, a state without a user is nobody', () => {
    const me = room({ name: 'Eu', color: '#000000', self: 's' });
    const states: Record<string, unknown>[] = [
      { user: { name: '\u202eBia\n', color: 'red;inset:0', self: 'x' }, at: { v: 'canvas', x: 1 } },
      { user: { name: 5, color: '#112233', self: 's' }, at: 'x' },
      { at: { v: 'canvas' } },
      { user: 'root' },
    ];
    states.forEach((s) => {
      const a = room(null);
      a.setLocalState(s);
      relay(a, me);
    });
    const got = peersAt(me).map(({ id: _id, ...p }) => p);
    expect(got).toHaveLength(2);
    expect(got).toContainEqual({ name: 'Bia', color: '#30bced', own: false, at: { v: 'canvas' } });
    expect(got).toContainEqual({ name: '', color: '#112233', own: true, at: null });
  });
  it('at most 50 people', () => {
    const me = room();
    for (let i = 0; i < 60; i++) relay(room(), me);
    expect(peersAt(me)).toHaveLength(50);
  });
  it('once per frame, not for our own moves, and never after it stopped', () => {
    const me = room();
    const bia = room();
    const seen: LivePeer[][] = [];
    const stop = watchPeers(me, (p) => seen.push(p));
    expect(seen).toEqual([[]]);
    publishAt(me, canvas({ x: 1, y: 1 }));
    vi.advanceTimersByTime(50);
    expect(seen).toHaveLength(1);
    for (let i = 0; i < 5; i++) {
      bia.setLocalStateField('at', { v: 'canvas', x: i, y: 0 });
      relay(bia, me);
    }
    vi.advanceTimersByTime(50);
    expect(seen).toHaveLength(2);
    expect(seen[1][0].at).toEqual({ v: 'canvas', x: 4, y: 0 });
    // Gone in the middle of a drag: no one is left to draw.
    bia.setLocalState(null);
    relay(bia, me);
    vi.advanceTimersByTime(50);
    expect(seen[2]).toEqual([]);
    relay(room(), me);
    stop();
    vi.advanceTimersByTime(50);
    expect(seen).toHaveLength(3);
  });
});

describe('timing', () => {
  it('is the one of the carets in a note', () => {
    expect([TAG_MS, DIM_MS]).toEqual([LABEL_HOLD_MS, IDLE_MS]);
    for (const age of [0, TAG_MS - 1, TAG_MS, DIM_MS - 1, DIM_MS, 1e6]) {
      const a = timing(500, 500 + age);
      const b = peerTiming(500, 500 + age);
      expect([a.tag, a.dim, a.next]).toEqual([b.label, b.idle, b.next]);
    }
  });
  it('PeerClock: a move wakes, the own window has no tag, 20 tags at most', () => {
    const c = new PeerClock();
    const p = (id: number, x: number, own = false): LivePeer => ({ id, name: 'A', color: '#111111', own, at: { v: 'canvas', x, y: 0 } });
    expect(c.see([p(1, 0), p(2, 0, true)], 0)).toEqual(new Map([[1, { tag: true, dim: false }], [2, { tag: false, dim: false }]]));
    expect(c.next).toBe(TAG_MS);
    expect(c.see([p(1, 0)], DIM_MS).get(1)).toEqual({ tag: false, dim: true });
    expect(c.next).toBe(Infinity);
    expect(c.see([p(1, 9)], DIM_MS + 1).get(1)).toEqual({ tag: true, dim: false });
    const many = c.see(Array.from({ length: 30 }, (_, i) => p(i + 1, 1)), 0);
    expect([...many.values()].filter((t) => t.tag)).toHaveLength(20);
  });
});

describe('refs', () => {
  it('issueRef is the recipe of the contract', async () => {
    expect(await issueRef('v1', 'n1')).toBe('c0a37cf8ad807ed4');
    expect(await issueRef('V1', 'n1')).toBe('c0a37cf8ad807ed4');
    expect(await issueRef('0b7e1c52-9d1f-4c7a-8a55-2f1d3c9e6b10', 'projetos-vis\u00e3o-geral')).toBe('31e2b2ebd7fa10e8');
    expect(await issueRef('v1', 'N1')).not.toBe(await issueRef('v1', 'n1'));
  });
  it('no id or no WebCrypto: none', async () => {
    expect(await issueRef('', 'n1')).toBeNull();
    vi.stubGlobal('crypto', {});
    expect(await issueRef('v1', 'n1')).toBeNull();
  });
  it('cards and columns: the hash and its place among equal ones', () => {
    expect(occurrenceRefs([hash('- [ ] Escrever o texto'), hash('Fazendo')])).toEqual(['db67cdb2:0', '544c7954:0']);
    expect(occurrenceRefs(['a', 'b', 'a', 'a'])).toEqual(['a:0', 'b:0', 'a:1', 'a:2']);
  });
});

describe('quietEcho: three real providers and a server that relays', () => {
  it('one move is one frame for each of the others', async () => {
    interface Sock { readyState: number; onopen: (() => void) | null; onclose: ((e: object) => void) | null; onmessage: ((e: { data: ArrayBuffer }) => void) | null }
    const here = new Set<Sock>();
    let sent = 0;
    let got = 0;
    // As the server does: an awareness frame (1) goes to all but its sender.
    class Socket implements Sock {
      static readonly OPEN = 1;
      readonly OPEN = 1;
      readyState = 0;
      binaryType = 'arraybuffer';
      onopen: Sock['onopen'] = null;
      onclose: Sock['onclose'] = null;
      onmessage: Sock['onmessage'] = null;
      constructor() {
        here.add(this);
        setTimeout(() => { this.readyState = 1; this.onopen?.(); }, 1);
      }
      send(data: Uint8Array): void {
        if (data[0] !== 1) return;
        sent++;
        for (const s of here) {
          if (s === this || s.readyState !== 1) continue;
          setTimeout(() => { got++; s.onmessage?.({ data: data.slice().buffer as ArrayBuffer }); }, 1);
        }
      }
      close(): void { this.readyState = 3; here.delete(this); }
    }
    const ps = ['Ana', 'Bia', 'Caio'].map((name) => {
      const p = new WebsocketProvider('ws://x', 'n', new Y.Doc(), { WebSocketPolyfill: Socket as unknown as typeof WebSocket, disableBc: true });
      p.awareness.setLocalState({ user: { name } });
      return p;
    });
    const live = ps.map((p) => p as unknown as LiveProvider);
    const move = async (x: number): Promise<[number, number]> => {
      sent = got = 0;
      publishAt(live[0].awareness, canvas({ x, y: 0 }));
      await vi.advanceTimersByTimeAsync(300);
      for (const l of live.slice(1)) expect(peersAt(l.awareness).find((p) => p.name === 'Ana')?.at).toEqual({ v: 'canvas', x, y: 0 });
      return [sent, got];
    };
    await vi.advanceTimersByTimeAsync(500);
    expect((await move(1))[0]).toBeGreaterThan(1); // what y-websocket does by itself
    for (const l of [...live, ...live]) quietEcho(l); // twice: once
    expect(await move(2)).toEqual([1, 2]);
    // Somebody says that Ana left: she says that she is here.
    sent = 0;
    const gone = new Awareness(new Y.Doc());
    applyAwarenessUpdate(gone, encodeAwarenessUpdate(ps[0].awareness, [ps[0].awareness.clientID]), 'x');
    const clock = gone.meta.get(ps[0].awareness.clientID)!;
    gone.states.delete(ps[0].awareness.clientID);
    gone.meta.set(ps[0].awareness.clientID, { ...clock, clock: clock.clock + 1 });
    applyAwarenessUpdate(ps[0].awareness, encodeAwarenessUpdate(gone, [ps[0].awareness.clientID]), ps[0]);
    expect(sent).toBe(1);
    expect(ps[0].awareness.getLocalState()?.user).toEqual({ name: 'Ana' });
    gone.destroy();
    // `destroy` takes the new handler off.
    const off = vi.spyOn(ps[1].awareness, 'off');
    const mine = (ps[1] as unknown as { _awarenessUpdateHandler: unknown })._awarenessUpdateHandler;
    for (const p of ps) p.destroy();
    expect(off).toHaveBeenCalledWith('update', mine);
    for (const p of ps) p.doc.destroy();
  });
  it('a provider without that handler is left alone', () => {
    expect(() => { quietEcho(null); quietEcho({ awareness: room() }); }).not.toThrow();
  });
});
