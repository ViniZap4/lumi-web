// @vitest-environment jsdom
//
// The properties line (SPEC-QUADRO-VIVO §11.1): `compose` picks the items,
// the line writes them in the theme's tones and `+N` names what it hides;
// a click on an item opens the grid at that property.

import { describe, it, expect, afterEach } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import PropLine from './PropLine.svelte';
import { compose } from '../../lib/notaline.ts';

HTMLCanvasElement.prototype.getContext = (() => null) as never;
let cmp: Record<string, any> | null = null;
let target: HTMLElement;
afterEach(() => {
  if (cmp) unmount(cmp);
  cmp = null;
  target?.remove();
});

describe('the properties line', () => {
  it('shows status, the urgent priority, the overdue due, progress and +N', () => {
    const props = [
      { key: 'status', type: 'status', value: 'doing' },
      { key: 'priority', type: 'select', value: 'p1' },
      { key: 'due', type: 'date', value: '2026-12-08' },
      { key: 'est', type: 'number', value: 3 },
    ];
    const line = compose({ today: '2026-12-10', closed: false, props, tasks: { total: 4, done: 1, late: 0 } });
    const opened: (string | null)[] = [];
    target = document.createElement('div');
    document.body.appendChild(target);
    cmp = mount(PropLine, {
      target,
      props: { line, today: '2026-12-10', status: () => ({ name: 'Fazendo', color: 'var(--accent)' }), keys: props.map((p) => ({ key: p.key, label: p.key })), tasks: { done: 1, doing: 1, total: 4 }, onopen: (k: string | null) => opened.push(k) },
    });
    flushSync();
    const el = target.querySelector<HTMLElement>('[data-testid="prop-line"]')!;
    expect(el.textContent).toContain('Fazendo');
    expect(el.textContent).toContain('p1');
    expect(el.querySelector('[data-key="due"]')?.classList.contains('warn')).toBe(true);
    expect(el.textContent).toContain('1/4');
    expect(el.querySelector('.more')?.textContent).toBe('+1');
    expect(el.querySelector('.more')?.getAttribute('title')).toBe('est');
    el.querySelector<HTMLElement>('[data-key="due"]')!.click();
    el.click();
    expect(opened).toEqual(['due', null]);
  });
});
