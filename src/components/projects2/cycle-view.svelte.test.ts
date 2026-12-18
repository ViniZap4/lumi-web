// @vitest-environment jsdom
//
// Ciclo and Relatórios (SPEC-NAVEGACAO-PROJETOS §6, N3), keyboard-only
// audit of the lazy views: the cursor row is visible on load in its column,
// the ruler's labels and the picker button are hint targets (`f`) that are
// not Tab stops, a carried issue is marked "levada → S2", the picker keys
// (`picker` context) move, fold, search and pick, and Relatórios hides a
// chart without data, steps between charts and shows each chart's table.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import CycleView2 from './CycleView2.svelte';
import CyclePicker from './CyclePicker.svelte';
import ReportsView2 from './ReportsView2.svelte';
import { HINT_SELECTOR } from '../../lib/hints.ts';
import { setReduceMotion } from '../../lib/motion.ts';
import { issueRegistry } from '../../lib/ops/projects2-parse.ts';
import { PlanCtx } from '../../lib/ops/core.ts';
import { cycleColumns } from '../../lib/projects2/cycle-view.ts';
import type { SummaryRow } from '../../lib/ops/projects2-cycles.ts';
import type { Row } from '../../lib/projects2/types.ts';

const reg = issueRegistry(new PlanCtx({ projects: { model: 2 } }));
const row = (path: string, o: Partial<Row> = {}): Row => ({ path, key: path.toUpperCase(), title: 'T ' + path, type: 'task', status: 'todo', category: 'todo', rank: 'a', projects: ['P.md'], ...o });
const cy = (n: number, o: Partial<SummaryRow> = {}): SummaryRow => ({ path: `C/S${n}.md`, title: `S${n}`, start: `2026-1${n}-01`, end: `2026-1${n}-14`, status: 'closed', planned: 4, done: 4, issues: 1, done_issues: 1, carried_out: 0, ...o });
const cycles = [cy(0, { planned: 10, done: 5 }), cy(1), cy(2, { status: 'active', planned: 6, done: 2 })];
const rows = [row('a'), row('b', { cycle: 'C/S2.md' }), row('c', { cycle: 'C/S2.md', carried: ['C/S1.md'] })];

let cmp: Record<string, unknown> | null = null;
beforeEach(() => {
  setReduceMotion(true);
  Element.prototype.scrollIntoView = function () {} as typeof Element.prototype.scrollIntoView;
});
afterEach(() => {
  if (cmp) unmount(cmp);
  cmp = null;
  document.body.innerHTML = '';
  setReduceMotion(false);
});

function showCycle(viewed: number, cur: string | null, col: 0 | 1 = 1) {
  const h = { onpickcycle: vi.fn(), onscrub: vi.fn(), onall: vi.fn(), onpick: vi.fn(), onopen: vi.fn(), onstatus: vi.fn() };
  cmp = mount(CycleView2, {
    target: document.body,
    props: { cycles, max: 10, viewed, report: null, calculating: false, local: false, today: '2026-12-17', cols: cycleColumns(rows, cycles[viewed].path), col, reg, projects: new Map(), here: 'P.md', cur, selected: new Set<string>(), fresh: new Set<string>(), ...h },
  });
  flushSync();
  return { el: document.querySelector('[data-testid="cycle-view"]')!, ...h };
}

describe('CycleView2', () => {
  it('shows the cursor row on load in the focused column', () => {
    const { el } = showCycle(2, 'b');
    const cur = el.querySelector('[data-testid="cycle-column"] [aria-selected="true"]')!;
    expect(cur.getAttribute('data-path')).toBe('b');
    expect(el.querySelector('[data-testid="cycle-backlog"] [aria-selected="true"]')).toBeNull();
  });
  it('labels every visible cycle and the picker button as hint targets, never Tab stops', () => {
    const { el, onpickcycle, onall } = showCycle(2, null);
    const labels = [...el.querySelectorAll<HTMLElement>('[data-testid="cycle-label"]')];
    expect(labels.map((x) => x.textContent)).toEqual(['S0', 'S1', 'S2']);
    const all = el.querySelector<HTMLElement>('[data-testid="cycle-all"]')!;
    for (const x of [...labels, all]) {
      expect(x.matches(HINT_SELECTOR)).toBe(true);
      expect(x.tabIndex).toBe(-1);
    }
    labels[0].click();
    expect(onpickcycle).toHaveBeenCalledWith(0);
    all.click();
    expect(onall).toHaveBeenCalled();
  });
  it('the viewed label says it in words; the closed cycle under plan says so', () => {
    const { el } = showCycle(0, null);
    const lab = el.querySelector('[data-testid="cycle-label"]')!;
    expect(lab.getAttribute('aria-label')).toBe('S0, encerrado, 5 de 10 pontos, abaixo do plano');
    expect(el.querySelector('[role="slider"]')?.getAttribute('aria-valuetext')).toBe('S0, encerrado, 5 de 10 pontos, abaixo do plano');
  });
  it('a closed cycle lists the issues a close carried out, marked', () => {
    const { el } = showCycle(1, null);
    const notes = [...el.querySelectorAll('[data-testid="issue-row-note"]')].map((x) => x.textContent);
    expect(notes).toEqual(['levada → S2']);
  });
  it('empty values never show: no goal, no load bar without capacity', () => {
    const { el } = showCycle(2, null);
    expect(el.querySelector('.cy-goal')).toBeNull();
    expect(el.querySelector('.cy-load')).toBeNull();
  });
});

describe('CyclePicker', () => {
  const many = [cy(0, { start: '2026-01-05', end: '2026-01-18' }), cy(1, { start: '2026-10-05', end: '2026-10-18', goal: 'Sincronização' }), cy(2, { status: 'active', start: '2026-12-07', end: '2026-12-20' }), cy(3, { status: 'planned', start: '2026-12-21', end: '2027-01-03' })];
  function show(viewed = 'C/S2.md') {
    const onpick = vi.fn();
    const onclose = vi.fn();
    cmp = mount(CyclePicker, { target: document.body, props: { cycles: many, viewed, today: '2026-12-17', onpick, onclose } });
    flushSync();
    const el = document.querySelector<HTMLElement>('[data-testid="cycle-picker"]')!;
    const key = (key: string, o: KeyboardEventInit = {}) => {
      el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...o }));
      flushSync();
    };
    return { el, onpick, onclose, key };
  }
  const sel = () => document.querySelector('[data-testid="cycle-picker"] [aria-selected="true"]')?.textContent?.trim() ?? '';
  it('opens on the viewed cycle; j moves, skipping section labels; Enter picks', () => {
    const { key, onpick } = show();
    expect(sel()).toMatch(/^S2/);
    key('j');
    expect(sel()).toMatch(/^S3/);
    key('j');
    expect(sel()).toMatch(/2026 T4/);
    key('j');
    expect(sel()).toMatch(/^S1/);
    key('Enter');
    expect(onpick).toHaveBeenCalledWith('C/S1.md');
  });
  it('folded quarters open with l; a query finds by goal; Esc clears, then closes', () => {
    const { el, key, onclose } = show();
    expect(el.textContent).not.toContain('S0');
    key('G');
    expect(sel()).toMatch(/2026 T1/);
    key('l');
    expect(el.textContent).toContain('S0');
    const input = el.querySelector('input')!;
    input.value = 'sincroniz';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    expect(sel()).toMatch(/^S1/);
    key('Escape');
    expect(input.value).toBe('');
    expect(onclose).not.toHaveBeenCalled();
    key('Escape');
    expect(onclose).toHaveBeenCalled();
  });
});

describe('ReportsView2', () => {
  it('shows only charts with data; h / l stop at the ends; t shows the table', () => {
    let api: { step(d: number): boolean; table(): void } | null = null;
    cmp = mount(ReportsView2, { target: document.body, props: { cycles, viewed: cycles[2], report: null, status: { issues: { total: 3, open: 2, done: 1 } }, rows, today: '2026-12-17' } });
    api = cmp as unknown as typeof api;
    flushSync();
    const charts = () => [...document.querySelectorAll('[data-testid="report-chart"]')].map((x) => x.getAttribute('data-chart'));
    expect(charts()).toEqual(['velocity', 'counts']);
    expect(api!.step(-1)).toBe(false);
    api!.table();
    flushSync();
    expect(document.querySelector('[data-chart="velocity"] table')?.textContent).toContain('S0');
    expect(api!.step(1)).toBe(true);
    flushSync();
    expect(document.querySelector('[data-chart="counts"]')?.classList.contains('on')).toBe(true);
    expect(api!.step(1)).toBe(false);
  });
  it('nothing to report: one calm line', () => {
    cmp = mount(ReportsView2, { target: document.body, props: { cycles: [], viewed: null, report: null, status: null, rows: [], today: '2026-12-17' } });
    flushSync();
    expect(document.querySelector('[data-testid="reports-view"]')?.textContent?.trim()).toBe('nada para relatar ainda');
  });
});
