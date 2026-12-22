// @vitest-environment jsdom
//
// The explorer can close in the tick it opened (a note picked by a deep
// link, a sign-out): its first focus and motion must not run then.

import { expect, it, vi } from 'vitest';
import { tick } from 'svelte';

const motion = vi.hoisted(() => ({ flyIn: vi.fn(), entrance: vi.fn() }));
vi.mock('./fx-motion.ts', async (orig) => ({ ...(await orig<object>()), ...motion }));

import { toasts } from '../../lib/toasts.svelte.ts';
import { FxController } from './fx-controller.svelte.ts';

const make = (ops: object = {}) => {
  const initial = { kind: 'none' };
  return new FxController(() => ({ bookName: 'L', initial, ops, yanked: null, sheet: false, onopen() {} }) as never, () => {}, { note: null, dir: '', showHidden: false });
};

it('closed in the tick it opened: no focus, no motion', async () => {
  const c = make();
  const focus = vi.spyOn(c as unknown as { focusCurrent(): void }, 'focusCurrent').mockImplementation(() => {});
  c.mounted();
  c.destroy();
  await tick();
  await tick();
  expect(focus).not.toHaveBeenCalled();
  expect(motion.flyIn).not.toHaveBeenCalled();
  expect(motion.entrance).not.toHaveBeenCalled();
});

it('left open, they run', async () => {
  const c = make();
  const focus = vi.spyOn(c as unknown as { focusCurrent(): void }, 'focusCurrent').mockImplementation(() => {});
  c.mounted();
  await tick();
  await tick();
  expect(focus).toHaveBeenCalledTimes(1);
  expect(motion.flyIn).toHaveBeenCalledTimes(1);
  c.destroy();
});

it('a dragged note that fails after the explorer closed: a toast; open, its own line', async () => {
  toasts.clear();
  const c = make({ offline: () => false, move: async () => Promise.reject(new Error('Sem permissão.')) });
  const folder = { kind: 'folder', path: 'a', name: 'a' } as never;
  await c.dropNote('n:1', folder);
  expect(c.flashMsg).toBe('Sem permissão.');
  expect(toasts.list).toEqual([]);
  c.destroy();
  await c.dropNote('n:1', folder);
  expect(toasts.list.map((x) => x.text)).toEqual(['Sem permissão.']);
});
