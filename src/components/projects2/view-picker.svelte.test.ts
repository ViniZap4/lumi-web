// @vitest-environment jsdom
//
// The view picker (`v`, SPEC-NAVEGACAO-PROJETOS §2) with Reduce Motion on:
// nothing animates, the digit picks at once, the seventh row is Visão geral,
// Esc clears the query, then closes. A refused key never shakes under
// Reduce Motion (§3.2: the notice only).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import ViewPicker from './ViewPicker.svelte';
import { refuseShake, setReduceMotion } from '../../lib/motion.ts';

const labels = { board: 'Quadro', list: 'Lista', tree: 'Árvore', cycle: 'Ciclo', roadmap: 'Roadmap', reports: 'Relatórios' };
let cmp: Record<string, unknown> | null = null;
const key = (el: Element, k: string) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));

beforeEach(() => setReduceMotion(true));
afterEach(() => {
  if (cmp) unmount(cmp);
  cmp = null;
  document.body.innerHTML = '';
  setReduceMotion(false);
});

function open(overview = true) {
  const onpick = vi.fn();
  const onclose = vi.fn();
  cmp = mount(ViewPicker, { target: document.body, props: { current: 'board', labels, overview, onpick, onclose } });
  flushSync();
  return { onpick, onclose, el: document.querySelector('[data-testid="p2-view-picker"]')! };
}

describe('view picker (Reduce Motion)', () => {
  it('lists the six views with digits, then Visão geral; no animation', () => {
    const { el } = open();
    const rows = [...el.querySelectorAll('[role="option"]')].map((r) => r.textContent?.trim());
    expect(rows).toEqual(['1 Quadro ●', '2 Lista', '3 Árvore', '4 Ciclo', '5 Roadmap', '6 Relatórios', 'Visão geral']);
    expect(el.classList.contains('anim')).toBe(false);
  });
  it('a digit picks at once', () => {
    const { el, onpick } = open();
    key(el, '4');
    expect(onpick).toHaveBeenCalledWith('cycle');
  });
  it('j moves, Enter runs; G reaches the overview', () => {
    const { el, onpick } = open();
    key(el, 'j');
    flushSync();
    key(el, 'Enter');
    expect(onpick).toHaveBeenLastCalledWith('list');
    key(el, 'G');
    flushSync();
    key(el, 'Enter');
    expect(onpick).toHaveBeenLastCalledWith('overview');
  });
  it('Esc clears the query, then closes', () => {
    const { el, onclose } = open(false);
    const input = el.querySelector('input')!;
    input.value = 'rel';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    expect(el.querySelectorAll('[role="option"]').length).toBe(1);
    key(input, 'Escape');
    flushSync();
    expect(onclose).not.toHaveBeenCalled();
    expect(el.querySelectorAll('[role="option"]').length).toBe(6);
    key(input, 'Escape');
    expect(onclose).toHaveBeenCalled();
  });
  it('a refusal does not shake under Reduce Motion', () => {
    const div = document.createElement('div');
    refuseShake(div);
    expect(div.classList.contains('shake')).toBe(false);
  });
});
