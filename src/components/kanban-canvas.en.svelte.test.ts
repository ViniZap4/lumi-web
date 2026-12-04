// @vitest-environment jsdom
//
// i18n: the board, the canvas, the card chips, task statuses and invalid
// canvas JSON render in English when English is active (and in pt-BR,
// the default, otherwise).

import { describe, it, expect, afterEach } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';
import KanbanBoard from './kanban/KanbanBoard.svelte';
import CanvasView from './canvas/CanvasView.svelte';
import KanbanMini from './KanbanMini.svelte';
import { memoryLiveText } from '../lib/live-text.ts';
import { setLocale } from '../lib/i18n/core.svelte.ts';
import { cardView, dueLabel, recurLabel } from '../lib/kanban/card-view.ts';
import { parseCanvas } from '../lib/canvas/canvas.ts';
import { statusName, modifierName } from '../lib/task-status-names.ts';
import { STATUS_ICON_LABEL } from '../lib/task-status-icons.ts';

const EP = Element.prototype as any;
EP.getAnimations ??= () => [];
EP.animate ??= () => ({ cancel() {}, finish() {}, play() {}, finished: Promise.resolve(), onfinish: null, currentTime: 0, effect: null });

const BOARD = '## Todo\n\n- [ ] alpha\n- [ ] beta\n\n## Done\n\n- [x] gamma\n\n%% kanban:settings\n```\n{"kanban-plugin":"board"}\n```\n%%';

let cmp: Record<string, any> | null = null;
let target: HTMLElement;

async function settle(): Promise<void> {
  for (let i = 0; i < 4; i++) {
    await tick();
    await new Promise((r) => setTimeout(r, 0));
  }
  flushSync();
}

afterEach(async () => {
  if (cmp) unmount(cmp);
  cmp = null;
  target?.remove();
  await setLocale('pt-BR');
});

function host(): HTMLElement {
  target = document.createElement('div');
  document.body.appendChild(target);
  return target;
}

describe('kanban and canvas in English', () => {
  it('the board toolbar, lanes and add buttons', async () => {
    await setLocale('en');
    cmp = mount(KanbanBoard, { target: host(), props: { doc: memoryLiveText(BOARD) } });
    await settle();
    const text = target.textContent ?? '';
    expect(text).toContain('2 lanes · 1/3 done');
    expect(text).toContain('Due soon');
    expect(text).toContain('Overdue');
    expect(text).toContain('+ Add card');
    expect(text).not.toMatch(/Vencendo|Adicionar cartão|colunas/);
    expect(target.querySelector('[data-testid="kanban-board"]')!.getAttribute('aria-label')).toBe('Kanban board');
  });

  it('switches live between pt-BR and English', async () => {
    cmp = mount(KanbanBoard, { target: host(), props: { doc: memoryLiveText(BOARD) } });
    await settle();
    expect(target.textContent).toContain('2 colunas · 1/3 concluído');
    await setLocale('en');
    flushSync();
    expect(target.textContent).toContain('2 lanes · 1/3 done');
  });

  it('the empty canvas and its tools', async () => {
    await setLocale('en');
    cmp = mount(CanvasView, { target: host(), props: { doc: memoryLiveText(''), mode: 'edit' } });
    await settle();
    expect(target.querySelector('[data-testid="canvas-empty"]')!.textContent).toContain('Empty canvas');
    expect(target.textContent).toContain('0 nodes · 0 connections');
    expect(target.querySelector('[role="toolbar"]')!.getAttribute('aria-label')).toBe('Canvas tools');
  });

  it('the mini board', async () => {
    await setLocale('en');
    cmp = mount(KanbanMini, { target: host(), props: { text: '' } });
    await settle();
    expect(target.textContent).toContain('Empty board');
  });

  it('card chips, due labels and recurrence', async () => {
    await setLocale('en');
    expect(dueLabel('2026-12-04', '2026-12-04')).toBe('today');
    expect(dueLabel('2026-12-04', '2026-12-05')).toBe('tomorrow');
    expect(dueLabel('2026-12-04', '2026-11-12')).toBe('Nov 12');
    expect(dueLabel('2026-12-04', '2025-11-12')).toBe('Nov 12, 2025');
    expect(recurLabel('every week')).toBe('every week');
    expect(recurLabel('every 2 days')).toBe('every 2 days');
    const v = cardView('Ship @{2026-12-05} #p1 est:1.5', false, '2026-12-04');
    expect(v.chips.find((c) => c.kind === 'due')?.title).toBe('Due: 2026-12-05');
    await setLocale('pt-BR');
    expect(dueLabel('2026-12-04', '2026-11-12')).toBe('12 nov');
    expect(recurLabel('every 2 days')).toBe('a cada 2 dias');
  });

  it('task status names: defaults translate, a book’s own names stay', async () => {
    await setLocale('en');
    expect(statusName({ symbol: '/', name: 'Em andamento' })).toBe('In progress');
    expect(statusName({ symbol: '/', name: 'Rodando' })).toBe('Rodando');
    expect(modifierName('!')).toBe('Important');
    expect(STATUS_ICON_LABEL.star).toBe('Star');
    await setLocale('pt-BR');
    expect(statusName({ symbol: '/', name: 'Em andamento' })).toBe('Em andamento');
    expect(STATUS_ICON_LABEL.star).toBe('Estrela');
  });

  it('invalid canvas JSON is explained in English', async () => {
    await setLocale('en');
    const p = parseCanvas('{"nodes": [1,]}');
    expect(p.ok).toBe(false);
    if (!p.ok) expect(p.error).toMatch(/\(line 1, column \d+\)$/);
  });
});
