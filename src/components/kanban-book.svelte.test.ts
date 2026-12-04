// @vitest-environment jsdom
//
// A board in a cross-book pane (SPEC-PARTE2 §3.1) follows ITS book's
// task status registry: card glyphs, done-ness and the status click
// (card.setStatus cycle) — never the open book's.

import { describe, it, expect, afterEach } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';
import KanbanBoard from './kanban/KanbanBoard.svelte';
import { memoryLiveText } from '../lib/live-text.ts';
import { taskStatuses } from '../lib/task-statuses.svelte.ts';
import { renderTaskStatuses } from '../lib/task-status-current.ts';
import { DEFAULT_TASK_STATUSES } from '../lib/ops/status.ts';

const EP = Element.prototype as any;
EP.getAnimations ??= () => [];
EP.animate ??= () => ({ cancel() {}, finish() {}, play() {}, finished: Promise.resolve(), onfinish: null, currentTime: 0, effect: null });

// In the other book `[/]` is "Aprovado", a DONE status that cycles to `-`.
const OTHER = DEFAULT_TASK_STATUSES.map((s) => (s.symbol === '/' ? { ...s, name: 'Aprovado', type: 'DONE', next: '-', icon: 'check' } : s));
const BOARD = '## Todo\n\n- [/] alpha\n- [ ] beta\n\n%% kanban:settings\n```\n{"kanban-plugin":"board"}\n```\n%%';

let cmp: Record<string, any> | null = null;
let target: HTMLElement;

async function settle(): Promise<void> {
  for (let i = 0; i < 4; i++) {
    await tick();
    await new Promise((r) => setTimeout(r, 0));
  }
  flushSync();
}

async function board(vaultID?: string) {
  target = document.createElement('div');
  document.body.appendChild(target);
  const doc = memoryLiveText(BOARD);
  cmp = mount(KanbanBoard, { target, props: { doc, autofocus: false, ...(vaultID ? { vaultID } : {}) } });
  await settle();
  const status = target.querySelector<HTMLElement>('[data-testid="kanban-card-status"]')!;
  return { doc, status, card: status.closest<HTMLElement>('.kb-card')! };
}

afterEach(() => {
  if (cmp) unmount(cmp);
  cmp = null;
  target?.remove();
  taskStatuses.byVault = {};
  taskStatuses.custom = {};
  taskStatuses.activate(null);
});

describe('a board in another book (cross-book pane)', () => {
  it('glyphs and done-ness follow the board’s book registry', async () => {
    taskStatuses.store('other', OTHER, true);
    const { status, card } = await board('other');
    expect(status.getAttribute('aria-label')).toContain('Aprovado');
    expect(card.classList.contains('done')).toBe(true);
    // The open book's registry on screen is untouched.
    expect(renderTaskStatuses().of('/').name).toBe('Em andamento');
  });

  it('without a book the open book’s registry applies', async () => {
    const { status, card } = await board();
    expect(status.getAttribute('aria-label')).toContain('Em andamento');
    expect(card.classList.contains('done')).toBe(false);
  });

  it('a status click advances by the board’s book (`next`), one ranged edit', async () => {
    taskStatuses.store('other', OTHER, true);
    const { doc, status } = await board('other');
    status.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    await settle();
    expect(doc.read()).toContain('- [-] alpha');
  });
});
