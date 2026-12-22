// @vitest-environment jsdom
// The mode pill's cross-fade: the label that leaves is decoration only.
import { it, expect } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import ModePill from './ModePill.svelte';

it('a new mode swaps the text; the old label fades behind it, hidden from readers', () => {
  const target = document.body.appendChild(document.createElement('div'));
  const props = $state({ mode: 'normal', label: 'Normal' });
  const cmp = mount(ModePill, { target, props });
  flushSync();
  const pill = target.querySelector<HTMLElement>('[data-testid="vim-mode"]')!;
  expect(pill.querySelector('.old')).toBeNull();
  for (const [label, from] of [['Insert', 'Normal'], ['Visual', 'Insert']]) {
    props.mode = label.toLowerCase();
    props.label = label;
    flushSync();
    expect(pill.textContent?.trim()).toBe(label);
    const old = pill.querySelectorAll<HTMLElement>('.old');
    expect(old).toHaveLength(1);
    expect(old[0].dataset.label).toBe(from);
    expect(old[0].getAttribute('aria-hidden')).toBe('true');
  }
  void unmount(cmp);
  target.remove();
});
