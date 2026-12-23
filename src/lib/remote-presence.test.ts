// @vitest-environment jsdom
// Peer presence over two real Yjs docs + y-protocols awareness, the
// way two clients see each other through the server's relay.
import { codeFolding, foldEffect, unfoldEffect } from '@codemirror/language';
import { describe, it, expect, afterEach, vi } from 'vitest';
import * as Y from 'yjs';
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate } from 'y-protocols/awareness';
import { EditorView } from '@codemirror/view';
import { EditorState, StateEffect } from '@codemirror/state';
import { remotePresence, publishPresenceMode, peerTiming, LABEL_HOLD_MS, IDLE_MS, MODE_THROTTLE_MS, type PresenceAwareness } from './remote-presence.ts';

const views: EditorView[] = [];
afterEach(() => {
  for (const v of views.splice(0)) v.destroy();
  vi.useRealTimers();
});

/** Local client (the one rendering) and a remote peer sharing a doc. */
function pair(text: string) {
  const localDoc = new Y.Doc();
  const ytext = localDoc.getText('content');
  ytext.insert(0, text);
  const peerDoc = new Y.Doc();
  Y.applyUpdate(peerDoc, Y.encodeStateAsUpdate(localDoc));
  const local = new Awareness(localDoc);
  local.setLocalStateField('user', { name: 'Me', color: '#7aa2f7' });
  const peer = new Awareness(peerDoc);
  const view = new EditorView({
    state: EditorState.create({ doc: text, extensions: [remotePresence(ytext, local as unknown as PresenceAwareness)] }),
    parent: document.body,
  });
  views.push(view);
  /** The peer publishes `state` (JSON round trip, like the wire). */
  const publish = (state: Record<string, unknown> | null) => {
    peer.setLocalState(state == null ? null : JSON.parse(JSON.stringify(state)));
    applyAwarenessUpdate(local, encodeAwarenessUpdate(peer, [peer.clientID]), 'remote');
  };
  const rel = (i: number) => Y.createRelativePositionFromTypeIndex(peerDoc.getText('content'), i);
  return { view, local, peer, peerDoc, publish, rel };
}

const tag = (v: EditorView) => v.scrollDOM.querySelector<HTMLElement>('.cm-peer-tag')?.textContent ?? null;
const caret = (v: EditorView) => v.contentDOM.querySelector<HTMLElement>('.cm-ySelectionCaret');

describe('remotePresence', () => {
  it('draws a Mac-shaped peer (client: apple, relpos JSON, mode normal) as a block over the character', () => {
    const { view, publish, rel } = pair('hello world');
    publish({
      user: { name: 'Vini', color: '#bb9af7', colorLight: '#bb9af733', username: 'vini', client: 'apple' },
      cursor: { anchor: rel(6), head: rel(6) },
      mode: 'normal',
    });
    const c = caret(view)!;
    expect(c).toBeTruthy();
    expect(c.classList.contains('cm-peer-block')).toBe(true);
    expect(c.querySelector('.cm-peer-cell')!.textContent).toBe('w');
    expect(tag(view)).toBe('Vini');
    expect(view.contentDOM.textContent).not.toContain('Vini'); // LUMI-406: no part of the text
    expect(c.style.getPropertyValue('--peer')).toBe('#bb9af7');
  });

  it('a peer that publishes only `user` (the Mac before this fix) draws no caret', () => {
    const { view, publish } = pair('hello');
    publish({ user: { name: 'Vini', color: '#bb9af7' } });
    expect(caret(view)).toBeNull();
  });

  it('missing mode (older clients) is a line; insert is a line; replace an underline', () => {
    const { view, publish, rel } = pair('hello');
    publish({ user: { name: 'A', color: '#9ece6a' }, cursor: { anchor: rel(2), head: rel(2) } });
    expect(caret(view)!.classList.contains('cm-peer-bar')).toBe(true);
    expect(caret(view)!.querySelector('.cm-peer-cell')).toBeNull();
    publish({ user: { name: 'A', color: '#9ece6a' }, cursor: { anchor: rel(2), head: rel(2) }, mode: 'insert' });
    expect(caret(view)!.classList.contains('cm-peer-bar')).toBe(true);
    publish({ user: { name: 'A', color: '#9ece6a' }, cursor: { anchor: rel(2), head: rel(2) }, mode: 'replace' });
    expect(caret(view)!.classList.contains('cm-peer-underline')).toBe(true);
    expect(caret(view)!.querySelector('.cm-peer-cell')!.textContent).toBe('l');
  });

  it('visual: the selection is tinted and the block sits on the last selected character', () => {
    const { view, publish, rel } = pair('hello world');
    publish({ user: { name: 'A', color: '#9ece6a', colorLight: '#9ece6a33' }, cursor: { anchor: rel(0), head: rel(5) }, mode: 'visual' });
    const tinted = [...view.contentDOM.querySelectorAll<HTMLElement>('.cm-ySelection')]
      .map((n) => {
        const c = n.cloneNode(true) as HTMLElement;
        c.querySelectorAll('.cm-ySelectionCaret').forEach((x) => x.remove());
        return c.textContent;
      })
      .join('');
    expect(tinted).toBe('hello');
    expect(caret(view)!.querySelector('.cm-peer-cell')!.textContent).toBe('o');
  });

  it('block at line end is one space wide', () => {
    const { view, publish, rel } = pair('ab\ncd');
    publish({ user: { name: 'A', color: '#9ece6a' }, cursor: { anchor: rel(2), head: rel(2) }, mode: 'normal' });
    expect(caret(view)!.querySelector('.cm-peer-cell')!.textContent).toBe(' ');
  });

  it('the caret DOM is reused across moves and mode changes', () => {
    const { view, publish, rel } = pair('hello');
    publish({ user: { name: 'A', color: '#9ece6a' }, cursor: { anchor: rel(1), head: rel(1) }, mode: 'normal' });
    const first = caret(view);
    publish({ user: { name: 'A', color: '#9ece6a' }, cursor: { anchor: rel(1), head: rel(1) }, mode: 'insert' });
    expect(caret(view)).toBe(first);
    expect(first!.classList.contains('cm-peer-bar')).toBe(true);
  });

  it('a malformed position from a peer draws nothing and does not throw', () => {
    const { view, publish } = pair('hello');
    expect(() => publish({ user: { name: 'A', color: '#9ece6a' }, cursor: { anchor: { item: { client: 1, clock: 99 } }, head: 5 } })).not.toThrow();
    expect(caret(view)).toBeNull();
  });

  it('the name tag shows on movement, hides after LABEL_HOLD_MS, and the caret dims after IDLE_MS (timers, not CSS)', () => {
    vi.useFakeTimers();
    const { view, publish, rel } = pair('hello');
    publish({ user: { name: 'A', color: '#9ece6a' }, cursor: { anchor: rel(1), head: rel(1) }, mode: 'normal' });
    expect(tag(view)).toBe('A');
    vi.advanceTimersByTime(LABEL_HOLD_MS + 300);
    expect(tag(view)).toBeNull();
    publish({ user: { name: 'A', color: '#9ece6a' }, cursor: { anchor: rel(2), head: rel(2) }, mode: 'normal' });
    expect(tag(view)).toBe('A');
    vi.advanceTimersByTime(IDLE_MS + 20);
    expect(caret(view)!.classList.contains('cm-peer-idle')).toBe(true);
    expect(tag(view)).toBeNull();
  });

  it('a departed peer disappears', () => {
    const { view, publish, rel } = pair('hello');
    publish({ user: { name: 'A', color: '#9ece6a' }, cursor: { anchor: rel(1), head: rel(1) } });
    expect(caret(view)).toBeTruthy();
    publish(null);
    expect([caret(view), tag(view)]).toEqual([null, null]);
  });

  describe('LUMI-406', () => {
    const point = (el: Element, type: string) => el.dispatchEvent(new Event(type, { bubbles: true }));

    it('pointing at a caret brings its name back, and takes it away again', () => {
      vi.useFakeTimers();
      const { view, publish, rel } = pair('hello');
      publish({ user: { name: 'A', color: '#9ece6a' }, cursor: { anchor: rel(1), head: rel(1) } });
      vi.advanceTimersByTime(LABEL_HOLD_MS + 300);
      expect(tag(view)).toBeNull();
      point(caret(view)!, 'pointerover');
      vi.advanceTimersByTime(LABEL_HOLD_MS * 2);
      expect(tag(view)).toBe('A');
      point(caret(view)!, 'pointerout');
      vi.advanceTimersByTime(300);
      expect(tag(view)).toBeNull();
    });

    it('a caret inside folded text draws neither itself nor a name, until it is opened', () => {
      const { view, publish, rel } = pair('# Apps\ninside\n');
      view.dispatch({ effects: StateEffect.appendConfig.of(codeFolding()) });
      view.dispatch({ effects: foldEffect.of({ from: 6, to: 13 }) });
      publish({ user: { name: 'A', color: '#9ece6a' }, cursor: { anchor: rel(9), head: rel(9) } });
      const shown = () => {
        (view as unknown as { measure(): void }).measure();
        return [!!caret(view), !!view.scrollDOM.querySelector('.cm-peer-tag.on')];
      };
      expect(shown()).toEqual([false, false]);
      view.dispatch({ effects: unfoldEffect.of({ from: 6, to: 13 }) });
      expect(shown()[0]).toBe(true);
    });

    it("the person's own other window: a quiet caret that names itself only when pointed at", () => {
      const { view, local, publish, rel } = pair('hello');
      local.setLocalStateField('user', { name: 'Ana', self: 'a1', color: '#9ece6a' });
      publish({ user: { name: 'Ana', self: 'a1', color: '#9ece6a' }, cursor: { anchor: rel(1), head: rel(1) } });
      expect([caret(view)!.classList.contains('cm-peer-own'), tag(view)]).toEqual([true, null]);
      point(caret(view)!, 'pointerover');
      expect(tag(view)).toBe('Você, em outro lugar');
    });

    it('a colour that carries CSS, or a name that is no text, is not drawn', () => {
      const { view, publish, rel } = pair('hello\nworld');
      publish({ user: { name: { a: 1 }, color: 'red; position: fixed', colorLight: '#9ece6a33; position: fixed; inset: 0' }, cursor: { anchor: rel(0), head: rel(8) } });
      expect(view.dom.innerHTML).not.toMatch(/position: ?fixed|inset/);
      expect(tag(view)).toBe('Anonymous');
      expect(caret(view)!.style.getPropertyValue('--peer')).toBe('#30bced');
    });

    it('a crowd: at most 50 carets and 20 names', () => {
      const { view, local, publish, rel } = pair('hello');
      publish(null);
      const cursor = { anchor: rel(1), head: rel(1) };
      const ids = Array.from({ length: 300 }, (_, i) => 1_000 + i);
      for (const id of ids) local.states.set(id, { user: { name: `P${id}` }, cursor });
      local.emit('change', [{ added: ids, updated: [], removed: [] }, 'remote']);
      expect(view.contentDOM.querySelectorAll('.cm-ySelectionCaret').length).toBe(50);
      expect(view.scrollDOM.querySelectorAll('.cm-peer-tag').length).toBe(20);
    });

    it('learns that it is the own window when its own value comes later', () => {
      const { view, local, publish, rel } = pair('hello');
      local.setLocalStateField('user', { name: 'Ana', color: '#9ece6a' });
      publish({ user: { name: 'Ana', self: 'a1', color: '#9ece6a' }, cursor: { anchor: rel(1), head: rel(1) } });
      expect(caret(view)!.classList.contains('cm-peer-own')).toBe(false);
      local.setLocalStateField('user', { name: 'Ana', self: 'a1', color: '#9ece6a' });
      expect(caret(view)!.classList.contains('cm-peer-own')).toBe(true);
    });

    it('somebody else with the same name, or a client that does not say who it is, is not taken for it', () => {
      const { view, local, publish, rel } = pair('hello');
      local.setLocalStateField('user', { name: 'Ana', self: 'a1', color: '#9ece6a' });
      for (const self of ['b2', undefined]) {
        publish({ user: { name: 'Ana', self, color: '#9ece6a' }, cursor: { anchor: rel(1), head: rel(1) } });
        expect([caret(view)!.classList.contains('cm-peer-own'), tag(view)]).toEqual([false, 'Ana']);
      }
    });
  });
});

describe('peerTiming', () => {
  it('label → plain → idle', () => {
    expect(peerTiming(0, 0)).toEqual({ label: true, idle: false, next: LABEL_HOLD_MS });
    expect(peerTiming(0, LABEL_HOLD_MS)).toEqual({ label: false, idle: false, next: IDLE_MS });
    expect(peerTiming(0, IDLE_MS)).toEqual({ label: false, idle: true, next: Infinity });
  });
});

describe('publishPresenceMode', () => {
  it('sends at once, then at most once per throttle window with the latest value; unchanged sends nothing', () => {
    vi.useFakeTimers();
    const aw = new Awareness(new Y.Doc());
    aw.setLocalStateField('user', { name: 'Me' });
    const sets = vi.spyOn(aw, 'setLocalStateField');
    const a = aw as unknown as PresenceAwareness;
    publishPresenceMode(a, 'insert');
    expect(aw.getLocalState()!.mode).toBe('insert');
    publishPresenceMode(a, 'normal');
    publishPresenceMode(a, 'visual');
    expect(sets).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(MODE_THROTTLE_MS);
    expect(sets).toHaveBeenCalledTimes(2);
    expect(aw.getLocalState()!.mode).toBe('visual');
    vi.advanceTimersByTime(MODE_THROTTLE_MS * 2);
    publishPresenceMode(a, 'visual');
    expect(sets).toHaveBeenCalledTimes(2);
  });

  it('read-only / headless sessions (no local state) publish nothing', () => {
    const aw = new Awareness(new Y.Doc());
    aw.setLocalState(null);
    publishPresenceMode(aw as unknown as PresenceAwareness, 'normal');
    expect(aw.getLocalState()).toBeNull();
  });
});
