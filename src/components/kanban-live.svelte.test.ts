// @vitest-environment jsdom
//
// Several people on one kanban (CRDT protocol §4.5, `at` v "board"), and what
// happens to a drag or an edit when somebody else changes the board.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import * as Y from 'yjs';
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness';
import KanbanBoard from './kanban/KanbanBoard.svelte';
import { memoryLiveText } from '../lib/live-text.ts';
import { yLiveText } from '../lib/live-text-y.ts';

const BOARD = '## Fazer\n\n- [ ] alpha\n- [ ] beta\n\n## Fazendo\n\n- [ ] gamma\n\n%% kanban:settings\n```\n{"kanban-plugin":"board"}\n```\n%%';
(globalThis as any).CSS ??= { escape: (s: string) => s.replace(/[^\w-]/g, (c) => `\\${c.charCodeAt(0).toString(16)} `) };
const EP = Element.prototype as any;
EP.getAnimations ??= () => [];
EP.animate ??= () => ({ cancel() {}, finish() {}, play() {}, finished: Promise.resolve(), onfinish: null, currentTime: 0, effect: null });

let cmp: Record<string, any> | null = null;
let target: HTMLElement;
const made: Awareness[] = [];
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function settle(ms = 40): Promise<void> {
  await tick();
  await wait(ms);
  flushSync();
}
afterEach(() => {
  if (cmp) unmount(cmp);
  cmp = null;
  target?.remove();
  for (const a of made.splice(0)) a.destroy();
  vi.restoreAllMocks();
});
function person(name: string | null): Awareness {
  const a = new Awareness(new Y.Doc());
  a.setLocalState(name === null ? null : { user: { name, color: '#9ece6a' } });
  made.push(a);
  return a;
}
const relay = (from: Awareness, to: Awareness) => applyAwarenessUpdate(to, encodeAwarenessUpdate(from, [from.clientID]), 'ws');
async function open(me: Awareness, doc: any = memoryLiveText(BOARD)) {
  target = document.createElement('div');
  document.body.appendChild(target);
  cmp = mount(KanbanBoard, { target, props: { doc, provider: { awareness: me } as never } });
  await vi.waitFor(() => expect(me.getLocalState() === null || (me.getLocalState() as any).at).toBeTruthy(), 4000);
  await settle();
  return { doc, root: target.querySelector<HTMLElement>('[data-testid="kanban-board"]')! };
}
const q = (sel: string) => [...target.querySelectorAll<HTMLElement>(sel)];
const at = (a: Awareness) => (a.getLocalState() as any)?.at;
const card = (text: string) => q('.kb-card').find((c) => c.textContent?.includes(text) && !c.closest('.kb-ghost'))!;
const key = (el: Element, k: string) => {
  el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  flushSync();
};
const pointer = (el: EventTarget, type: string, x: number, y: number) => {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: x, clientY: y });
  Object.defineProperties(e, { pointerId: { value: 1 }, pointerType: { value: 'mouse' } });
  el.dispatchEvent(e);
  flushSync();
};
/** Lift a card, in a board laid out as two columns of 200 px, cards of 40 px
 *  (jsdom has no layout). */
function layout(): void {
  const box = (el: Element): [number, number, number, number] => {
    const lane = el.closest('[data-lane-index]');
    if (!lane) return [0, 0, 400, 400];
    const x = Number((lane as HTMLElement).dataset.laneIndex) * 200;
    const c = el.closest('.kb-card');
    if (!c) return [x, 0, 200, 400];
    return [x, [...c.parentElement!.children].indexOf(c) * 40, 200, 40];
  };
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const [x, y, w, h] = box(this);
    return new DOMRect(x, y, w, h);
  });
  vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) { return box(this)[1]; });
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) { return box(this)[3]; });
}
async function lift(text: string): Promise<void> {
  const r = card(text).getBoundingClientRect();
  pointer(card(text), 'pointerdown', r.left + 5, r.top + 20);
  pointer(window, 'pointermove', r.left + 5, r.top + 30);
  await settle(120);
}
/** The refs of the cards, as this board says them. */
async function refs(me: Awareness, root: HTMLElement): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const name of ['alpha', 'beta', 'gamma']) {
    out[name] = at(me).card;
    key(root, name === 'beta' ? 'l' : 'j');
    await settle(130);
  }
  return out;
}

describe('the others on a kanban', () => {
  it('says which card the cursor is on, as the ref of the contract, and nothing about the text', async () => {
    const me = person('Ana');
    const doc = memoryLiveText('## Fazendo\n\n- [ ] Escrever o texto\n');
    const before = doc.read();
    await open(me, doc);
    expect(at(me)).toEqual({ v: 'board', card: 'db67cdb2:0' });
    expect(JSON.stringify(me.getLocalState())).not.toContain('Escrever');
    expect(doc.read()).toBe(before);
  });

  it('draws their card, their name and their disc; two on one card are both seen', async () => {
    const me = person('Ana');
    const { root } = await open(me);
    const r = await refs(me, root);
    const [bia, rui] = [person('Bia'), person('<b>Rui</b>')];
    for (const p of [bia, rui]) {
      p.setLocalStateField('at', { v: 'board', card: r.beta });
      relay(p, me);
    }
    await settle();
    const marks = [...card('beta').querySelectorAll('[data-testid="peer-mark"]')];
    expect(marks.map((m) => m.textContent)).toEqual(expect.arrayContaining(['Bia', '<b>Rui</b>']));
    expect(marks.every((m) => !m.querySelector('b'))).toBe(true);
    expect(q('[data-testid="peer-disc"]').map((d) => d.getAttribute('aria-label')).sort()).toEqual(['<b>Rui</b> está aqui', 'Bia está aqui']);
    removeAwarenessStates(me, [bia.clientID], 'ws');
    await settle();
    expect(card('beta').querySelectorAll('[data-testid="peer-mark"]').length).toBe(1);
  });

  it('TestKanbanLive_UnknownRefSaysNothing: only the row of people', async () => {
    const me = person('Ana');
    await open(me);
    const bia = person('Bia');
    bia.setLocalStateField('at', { v: 'board', card: 'ffffffff:0', drag: { card: 'ffffffff:0', col: '"] *' } });
    relay(bia, me);
    await settle();
    expect(q('[data-testid="peer-mark"], [data-testid="peer-ghost"]').length).toBe(0);
    expect(q('[data-testid="peer-disc"]').length).toBe(1);
  });

  it('TestKanbanLive_GhostEnds: Esc, leaving, and a drop when the card arrives or after 2 s', async () => {
    const me = person('Ana');
    const { root, doc } = await open(me);
    const r = await refs(me, root);
    const col = '544c7954:0'; // "Fazendo"
    const bia = person('Bia');
    const ghosts = () => q('[data-testid="peer-ghost"]');
    const say = async (drag: unknown) => {
      bia.setLocalStateField('at', { v: 'board', card: r.alpha, ...(drag ? { drag } : {}) });
      relay(bia, me);
      await settle();
    };
    await say({ card: r.alpha, col, before: r.gamma });
    expect(ghosts().map((g) => g.textContent)).toEqual(['alphaBia']);
    expect(ghosts()[0]!.closest('[data-lane-index]')!.getAttribute('data-lane-index')).toBe('1');
    await say(null); // Esc
    expect(ghosts().length).toBe(0);
    await say({ card: r.alpha, col });
    expect(ghosts().length).toBe(1);
    removeAwarenessStates(me, [bia.clientID], 'ws'); // gone in the middle of it
    await settle();
    expect(ghosts().length).toBe(0);
    await say({ card: r.alpha, col });
    await say({ card: r.alpha, col, done: true });
    expect(ghosts().length).toBe(1);
    await wait(2100); // the card never came
    expect(ghosts().length).toBe(0);
    await say({ card: r.alpha, col });
    await say({ card: r.alpha, col, done: true });
    expect(ghosts().length).toBe(1);
    const s = doc.read();
    const [a, g] = [s.indexOf('- [ ] alpha\n'), s.indexOf('- [ ] gamma\n') + 12];
    doc.remote([{ from: a, to: a + 12, insert: '' }, { from: g, to: g, insert: '- [ ] alpha\n' }]);
    await settle();
    expect(ghosts().length).toBe(0);
  });

  it('my drag is told while it moves and withdrawn on Esc', async () => {
    const me = person('Ana');
    await open(me);
    layout();
    await lift('alpha');
    expect(at(me).drag).toMatchObject({ card: at(me).card });
    pointer(window, 'pointermove', 205, 30);
    await settle(120);
    expect(at(me).drag.col).toBe('544c7954:0');
    key(window as never, 'Escape');
    await settle(20);
    expect(at(me).drag).toBeUndefined();
  });

  it('TestKanbanLive_DropAfterTheEdit: `done` goes out with the text already changed, and is taken back', async () => {
    const me = person('Ana');
    const { doc } = await open(me);
    layout();
    const before = doc.read();
    const said: Array<[unknown, boolean]> = [];
    me.on('update', () => at(me)?.drag && said.push([at(me).drag.done, doc.read() !== before]));
    await lift('alpha');
    pointer(window, 'pointermove', 205, 30);
    await settle(120);
    pointer(window, 'pointerup', 205, 30);
    await settle();
    expect(said.at(-1)).toEqual([true, true]);
    expect(said.filter(([d]) => !d).every(([, moved]) => !moved)).toBe(true);
    expect(doc.read().indexOf('alpha')).toBeGreaterThan(doc.read().indexOf('Fazendo'));
    await wait(2100);
    expect(at(me).drag).toBeUndefined();
  });

  it('TestKanbanLive_ReaderSaysNothing: a reader sees the others and publishes null', async () => {
    const me = person(null);
    await open(me, memoryLiveText(BOARD, false));
    const bia = person('Bia');
    relay(bia, me);
    await vi.waitFor(() => expect(q('[data-testid="peer-disc"]').length).toBe(1), 4000);
    expect(me.getLocalState()).toBeNull();
  });

  it('leaves the room when it closes', async () => {
    const me = person('Ana');
    await open(me);
    unmount(cmp!);
    cmp = null;
    expect(at(me)).toBeNull();
  });

  it('TestKanbanLive_PresenceNeverWrites: the shared text gets no update from any of it', async () => {
    const y = new Y.Doc();
    y.getText('t').insert(0, BOARD);
    const updates = vi.fn();
    y.on('update', updates);
    const me = person('Ana');
    const { root } = await open(me, yLiveText(y.getText('t')));
    const r = await refs(me, root);
    const bia = person('Bia');
    bia.setLocalStateField('at', { v: 'board', card: r.beta, edit: true });
    relay(bia, me);
    layout();
    await lift('alpha');
    key(window as never, 'Escape');
    await settle();
    expect(updates).not.toHaveBeenCalled();
  });
});

describe('somebody else changes the board meanwhile', () => {
  const edit = (doc: any, from: string, to: string) => {
    const i = doc.read().indexOf(from);
    doc.remote([{ from: i, to: i + from.length, insert: to }]);
    flushSync();
  };
  const type = async (value: string) => {
    const ta = target.querySelector<HTMLTextAreaElement>('.kb-edit')!;
    ta.value = value;
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    await settle(5);
    key(ta, 'Enter');
    await settle();
  };
  const startEdit = async (root: HTMLElement) => {
    key(root, 'i');
    await settle();
    expect(target.querySelector<HTMLTextAreaElement>('.kb-edit')?.value).toBe('alpha');
  };
  const steal = (doc: any) => {
    const s = doc.read();
    const [a, g] = [s.indexOf('- [ ] alpha\n'), s.indexOf('- [ ] gamma\n')];
    doc.remote([{ from: a, to: a + 12, insert: '' }, { from: g, to: g, insert: '- [ ] alpha\n' }]);
    flushSync();
  };

  it('TestKanbanDrag_PeerEditsMyCard: the drag goes on and the drop moves the card as it is now', async () => {
    const { doc } = await open(person('Ana'));
    layout();
    await lift('alpha');
    edit(doc, 'alpha', 'alpha 2');
    await settle();
    expect(target.querySelector('.kb')!.classList.contains('dragging')).toBe(true);
    pointer(window, 'pointermove', 205, 30);
    await settle(60);
    pointer(window, 'pointerup', 205, 30);
    await settle(300);
    expect(target.querySelector('.kb')!.classList.contains('dragging')).toBe(false);
    expect(doc.read()).toContain('## Fazer\n\n- [ ] beta\n');
    expect(doc.read().indexOf('alpha 2')).toBeGreaterThan(doc.read().indexOf('Fazendo'));
  });

  it('they delete the card I drag: I am told, nothing else moves', async () => {
    const { doc } = await open(person('Ana'));
    layout();
    await lift('alpha');
    edit(doc, '- [ ] alpha\n', '');
    const now = doc.read();
    pointer(window, 'pointerup', 205, 30);
    await settle();
    expect(doc.read()).toBe(now);
    expect(target.querySelector('.kb-notice')?.textContent).toContain('apagou este cartão');
  });

  it('TestKanbanEdit_MovedCardIsNotTheNextOne: my edit goes to the card that moved', async () => {
    const { doc, root } = await open(person('Ana'));
    await startEdit(root);
    steal(doc);
    await settle();
    await type('alpha mine');
    expect(doc.read()).toContain('## Fazer\n\n- [ ] beta\n');
    expect(doc.read()).toContain('- [ ] alpha mine\n- [ ] gamma\n');
  });

  it('they change another part of the card I am typing in: the field stays, and both changes', async () => {
    const { doc, root } = await open(person('Ana'));
    await startEdit(root);
    edit(doc, 'alpha', 'big alpha');
    await settle();
    expect(target.querySelector<HTMLTextAreaElement>('.kb-edit')?.value).toBe('alpha');
    await type('alpha now');
    expect(doc.read()).toContain('- [ ] big alpha now\n');
  });

  it('TestKanbanEdit_DeletedCardKeepsMyText', async () => {
    const { doc, root } = await open(person('Ana'));
    await startEdit(root);
    const ta = target.querySelector<HTMLTextAreaElement>('.kb-edit')!;
    ta.value = 'alpha and what I typed';
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    await settle(5);
    edit(doc, '- [ ] alpha\n', '');
    await settle();
    if (target.querySelector('.kb-edit')) await type('alpha and what I typed');
    expect(doc.read()).toContain('- [ ] alpha and what I typed\n');
    expect(doc.read()).toContain('- [ ] beta\n');
  });

  it('two move one card at once: I am told there are two now, and nothing is deleted for me', async () => {
    const { doc, root } = await open(person('Ana'));
    key(root, 'L');
    await settle();
    expect(doc.read().match(/alpha/g)!.length).toBe(1);
    edit(doc, '- [ ] beta\n', '- [ ] alpha\n- [ ] beta\n'); // their insert, merged
    await settle();
    expect(target.querySelector('.kb-notice')?.textContent).toContain('ao mesmo tempo');
    expect(doc.read().match(/alpha/g)!.length).toBe(2);
  });

  it('they move it on after me: I am told where', async () => {
    const { doc, root } = await open(person('Ana'));
    key(root, 'L');
    await settle();
    const s = doc.read();
    const [a, b] = [s.indexOf('- [ ] alpha\n'), s.indexOf('- [ ] beta\n')];
    doc.remote([{ from: a, to: a + 12, insert: '' }, { from: b, to: b, insert: '- [ ] alpha\n' }]);
    await settle();
    expect(target.querySelector('.kb-notice')?.textContent).toContain('para Fazer depois de você');
  });
});
