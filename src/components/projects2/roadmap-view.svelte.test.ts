// @vitest-environment jsdom
//
// Roadmap v2 (SPEC-NAVEGACAO-PROJETOS §2, N4), keyboard-first audit of the
// lazy timeline: the cursor bar is visible on load (aria-selected, the
// listbox's active descendant), every bar has a hint-mode target (`f`) that
// is not a Tab stop, a click picks and a double click opens, cycles draw as
// bands and today as a line. Reduce Motion: reveal never smooth-scrolls.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import RoadmapView2 from './RoadmapView2.svelte';
import { roadmapModel } from '../../lib/projects2/roadmap.ts';
import { HINT_SELECTOR } from '../../lib/hints.ts';
import { setReduceMotion } from '../../lib/motion.ts';
import type { Row } from '../../lib/projects2/types.ts';

const row = (path: string, o: Partial<Row> = {}): Row => ({ path, key: path.toUpperCase(), title: 'T ' + path, type: 'task', status: 'todo', category: 'todo', rank: 'a', projects: ['P.md'], ...o });
const rows = [row('a', { start: '2026-12-01', due: '2026-12-09' }), row('b', { parent: 'a', due: '2026-12-20', category: 'active' })];
const model = roadmapModel(rows, rows, [{ path: 'c1', title: 'S1', start: '2026-12-07', end: '2026-12-20', status: 'active' }], [{ path: 'r1', title: 'v1', due: '2026-12-31', status: 'open' }], '2026-12-17');

let cmp: Record<string, unknown> | null = null;
const scrolls: ScrollToOptions[] = [];
beforeEach(() => {
  setReduceMotion(true);
  Element.prototype.scrollTo = function (o?: ScrollToOptions | number) {
    if (typeof o === 'object') scrolls.push(o);
  } as typeof Element.prototype.scrollTo;
});
afterEach(() => {
  if (cmp) unmount(cmp);
  cmp = null;
  scrolls.length = 0;
  document.body.innerHTML = '';
  setReduceMotion(false);
});

function show(cur: string | null) {
  const onpick = vi.fn();
  const onopen = vi.fn();
  cmp = mount(RoadmapView2, { target: document.body, props: { model, cur, zoom: 'weeks', fresh: new Set<string>(), label: 'Linha do tempo', onpick, onopen } });
  flushSync();
  return { onpick, onopen, el: document.querySelector('[data-testid="p2-roadmap"]')! };
}

describe('RoadmapView2', () => {
  it('shows the cursor bar on load', () => {
    const { el } = show('b');
    const cur = el.querySelector('[aria-selected="true"]')!;
    expect(cur.getAttribute('data-path')).toBe('b');
    expect(el.getAttribute('aria-activedescendant')).toBe(cur.id);
  });
  it('draws releases, issues with depth, a cycle band and a today line', () => {
    const { el } = show(null);
    expect([...el.querySelectorAll('[role="option"]')].map((x) => x.getAttribute('data-path'))).toEqual(['r1', 'a', 'b']);
    expect(el.querySelectorAll('.rm-dia').length).toBe(1);
    expect(el.querySelectorAll('.rm-bar').length).toBe(2);
    expect(el.querySelector('.rm-band')?.textContent).toBe('S1');
    expect(el.querySelector('.rm-today')).not.toBeNull();
  });
  it('every bar has a hint target that is not a Tab stop', () => {
    const { el } = show(null);
    const targets = [...el.querySelectorAll<HTMLElement>(HINT_SELECTOR)].filter((x) => x.closest('[role="option"]'));
    expect(new Set(targets.map((x) => x.closest('[role="option"]')!.getAttribute('data-path')))).toEqual(new Set(['r1', 'a', 'b']));
    for (const x of targets) expect(x.tabIndex).toBe(-1);
  });
  it('a click picks, a double click opens', () => {
    const { el, onpick, onopen } = show(null);
    const lab = el.querySelector<HTMLElement>('[data-path="a"] .rm-lab')!;
    lab.click();
    expect(onpick).toHaveBeenCalledWith('a');
    lab.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(onopen).toHaveBeenCalledWith('a');
  });
  it('Reduce Motion: scrolling into view is instant', () => {
    show('b');
    expect(scrolls.length).toBeGreaterThan(0);
    expect(scrolls.every((s) => s.behavior === 'auto')).toBe(true);
  });
});
