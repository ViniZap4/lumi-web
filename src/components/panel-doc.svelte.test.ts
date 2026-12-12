// @vitest-environment jsdom
//
// SPEC-QUADRO-VIVO §11, LUMI-271/272: the panel document both issue shapes
// share. On a card (an issue without a note): one rendered, interactive
// task list in the body; j/k walk one list of rows (the properties
// disclosure, the body's tasks, supporting notes, actions); x / Space
// change the task under the cursor as ONE card edit; the supporting notes
// list the card's links; "Promover a nota" shows a preview first.

import { describe, it, expect, afterEach } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';
import KanbanCardDetail from './kanban/KanbanCardDetail.svelte';
import { cardView } from '../lib/kanban/card-view.ts';
import { noteProps } from '../lib/props/placement.svelte.ts';

const EP = Element.prototype as any;
EP.getAnimations ??= () => [];
EP.animate ??= () => ({ cancel() {}, finish() {}, play() {}, finished: Promise.resolve(), onfinish: null, currentTime: 0, effect: null });
EP.scrollIntoView ??= () => {};

let cmp: Record<string, any> | null = null;
let target: HTMLElement;
async function settle(): Promise<void> {
  for (let i = 0; i < 4; i++) {
    await tick();
    await new Promise((r) => setTimeout(r, 20));
  }
  flushSync();
}
afterEach(() => {
  if (cmp) unmount(cmp);
  cmp = null;
  target?.remove();
});

const TEXT = 'Gravar o vídeo 📅 2026-12-08\nVer [[Roteiro]] antes.\n- [x] Roteiro\n- [ ] Edição';
const NOTES = [{ id: 'n1', path: 'Quadros/Roteiro.md', title: 'Roteiro' }, { id: 'n2', path: 'Outra.md', title: 'Outra' }] as any;

async function open(extra: Record<string, unknown> = {}) {
  target = document.createElement('div');
  document.body.appendChild(target);
  const edits: string[] = [];
  let promoted = 0;
  cmp = mount(KanbanCardDetail, {
    target,
    props: {
      view: cardView(TEXT, false, '2026-12-10'),
      text: TEXT,
      checked: false,
      lane: 'Fazendo',
      editable: true,
      today: '2026-12-10',
      focus: null,
      embedded: true,
      onedit: (t: string) => edits.push(t),
      onmeta: () => {},
      ontoggle: () => {},
      onarchive: () => {},
      ondelete: () => {},
      onpromote: () => promoted++,
      onclose: () => {},
      bookNotes: NOTES,
      boardPath: 'Quadros/Fluxo.md',
      vaultID: 'v1',
      ...extra,
    },
  });
  await settle();
  const root = target.querySelector<HTMLElement>('[data-testid="kanban-card-detail"]')!;
  root.focus();
  return { root, edits, promoted: () => promoted };
}
function key(el: HTMLElement, k: string, o: KeyboardEventInit = {}) {
  el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o }));
  flushSync();
}

describe('panel document: card shape', () => {
  it('the card keeps its own grid state; +N opens it; Esc closes the card in one press', async () => {
    noteProps.setOpen('panel', false);
    noteProps.setOpen('card', false);
    let closed = 0;
    const { root } = await open({ onclose: () => closed++ });
    const more = root.querySelector<HTMLElement>('[data-testid="card-props-more"]')!;
    expect(more.textContent).toBe('+2 propriedades');
    more.click();
    await settle();
    expect(noteProps.isOpen('card')).toBe(true);
    expect(noteProps.isOpen('panel')).toBe(false);
    expect(root.querySelector('[data-testid="card-props-more"]')).toBeNull();
    root.focus();
    key(root, 'Escape');
    expect(closed).toBe(1);
    noteProps.setOpen('card', false);
  });

  it('renders one interactive task list, the due as a chip and the progress line', async () => {
    const { root } = await open();
    expect(root.querySelectorAll('.pd-body input[data-task]')).toHaveLength(2);
    expect(root.querySelector('.kbd-subs')).toBeNull();
    expect(root.querySelector('[data-testid="kanban-detail-due-chip"]')?.textContent).not.toContain('📅');
    expect(root.querySelector('[data-testid="task-progress"]')?.textContent).toContain('1/2');
  });

  it('j walks rows in order; x changes the body task under the cursor (one card edit); Space stays the leader', async () => {
    const { root, edits } = await open();
    key(root, 'j'); // the card's properties are fields; the closed grid's `+N` is its one row
    expect(root.querySelector('.pd-cur')?.getAttribute('data-testid')).toBe('card-props-more');
    key(root, 'j'); // then the first task
    expect(root.querySelector('.pd-cur')?.textContent).toContain('Roteiro');
    key(root, 'K');
    key(root, 'J'); // first row after the properties: the first task
    await settle();
    expect(root.querySelector('.pd-cur')?.textContent).toContain('Roteiro');
    key(root, 'j');
    key(root, 'x');
    expect(edits.at(-1)).toContain('- [/] Edição');
    key(root, ' ');
    expect(edits).toHaveLength(1);
  });

  it('lists the card’s supporting notes and links an existing one through the picker', async () => {
    const { root, edits } = await open();
    const rows = [...root.querySelectorAll('[data-prow="note"]')];
    expect(rows.map((r) => r.textContent)).toEqual([expect.stringContaining('Quadros/Roteiro')]);
    target.querySelector<HTMLElement>('[data-testid="kanban-link-note"]')!.click();
    await settle();
    const opt = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((o) => o.textContent?.includes('Outra'));
    opt!.click();
    await settle();
    expect(edits.at(-1)?.endsWith('\n[[Outra]]')).toBe(true);
  });

  it('Promover a nota shows a preview before promoting', async () => {
    const { root, promoted } = await open();
    root.querySelector<HTMLElement>('[data-testid="kanban-promote"]')!.click();
    await settle();
    expect(root.querySelector('[data-testid="kanban-promote-preview"]')?.textContent).toContain('Gravar o vídeo');
    expect(promoted()).toBe(0);
    root.querySelector<HTMLElement>('[data-testid="kanban-promote-yes"]')!.click();
    expect(promoted()).toBe(1);
  });
});
