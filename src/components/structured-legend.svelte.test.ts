// @vitest-environment jsdom
//
// Regression (2026-12-03): canvas note → markdown note with Reduce Motion
// threw "Cannot read properties of undefined (reading 'e')" from the
// legend's keyed {#each}. Chrome fires `focusout` synchronously when the
// focused canvas view's DOM is removed, i.e. inside Svelte's commit of
// the batch that unmounted it; structuredFocus.blur wrote $state there,
// the legend's items changed under an {#each} already reconciled for
// that batch, and its commit looked up items it never created.

import { describe, it, expect, afterEach, beforeAll, afterAll } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';
import LegendHarness from '../test/fixtures/structured-focus/LegendHarness.svelte';
import { structuredFocus } from '../lib/structured-mode.svelte.ts';

// jsdom does not fire focusout when the focused element is removed;
// Chrome does, synchronously, from the removal. Emulate it.
const nativeRemove = Element.prototype.remove;
beforeAll(() => {
  Element.prototype.remove = function (this: Element) {
    const active = document.activeElement;
    if (active && active !== document.body && this.contains(active)) {
      active.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }));
    }
    nativeRemove.call(this);
  };
});
afterAll(() => {
  Element.prototype.remove = nativeRemove;
});

let cmp: Record<string, any> | null = null;
afterEach(() => {
  if (cmp) unmount(cmp);
  cmp = null;
  document.body.innerHTML = '';
});

const labels = (root: HTMLElement) =>
  Array.from(root.querySelectorAll('.items .item .label')).map((el) => el.textContent);

describe('structured view → markdown: the legend follows', () => {
  it('unmounting the focused canvas view does not break the legend', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const props = $state({ open: 'canvas' as 'canvas' | 'markdown' });
    cmp = mount(LegendHarness, { target, props });
    flushSync();
    (target.querySelector('[data-testid=focus-view]') as HTMLElement).focus();
    flushSync();
    expect(structuredFocus.current?.kind).toBe('canvas');
    expect(labels(target)).toContain('mover a vista');

    props.open = 'markdown';
    expect(() => flushSync()).not.toThrow();
    await tick();
    await Promise.resolve();
    flushSync();
    expect(structuredFocus.current).toBeNull();
    expect(structuredFocus.last).toBeNull();
    expect(labels(target)).toContain('rolar');
    expect(labels(target)).not.toContain('mover a vista');
  });
});
