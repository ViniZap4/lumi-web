// @vitest-environment jsdom
//
// A-116: a key that is held in the agenda writes once, whatever opens meanwhile.

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';

const w = vi.hoisted(() => ({ toggle: vi.fn(), move: vi.fn() }));
vi.mock('../../lib/dates/agenda.svelte.ts', async (orig) => {
  const m = await orig<typeof import('../../lib/dates/agenda.svelte.ts')>();
  const row = (title: string, order: number) => ({ kind: 'task', note: 'd.md', note_id: 'd', order, title, date: '2026-12-23', due: '2026-12-23', done: false, addr: { h: title, n: 0 } }) as never;
  return {
    ...m,
    toggleItem: w.toggle,
    rescheduleItem: w.move,
    AgendaStore: class extends m.AgendaStore {
      override async load() {
        this.today = '2026-12-23';
        this.items = [row('A', 0), row('B', 1), row('C', 2)];
      }
    },
  };
});

import AgendaView from './AgendaView.svelte';

Element.prototype.scrollIntoView ??= () => {};
let cmp: Record<string, unknown>;
const onopen = vi.fn();
const at = () => document.querySelector('[aria-current="true"] .ag-title')?.textContent;
async function press(key: string, repeat = false): Promise<void> {
  const el = document.activeElement === document.body ? document.querySelector('[data-testid=agenda-view]')! : document.activeElement!;
  el.dispatchEvent(new KeyboardEvent('keydown', { key, repeat, bubbles: true, cancelable: true }));
  await tick();
  await new Promise((r) => setTimeout(r, 0));
  flushSync();
}
async function hold(key: string, n = 6): Promise<void> {
  await press(key);
  for (let i = 0; i < n; i++) await press(key, true);
}
beforeEach(async () => {
  for (const f of [w.toggle, w.move, onopen]) f.mockReset().mockResolvedValue({ ok: true, undo: async () => true });
  cmp = mount(AgendaView, { target: document.body, props: { vaultID: 'v1', onopen, onflash: vi.fn() } });
  flushSync();
  await tick();
  document.querySelector<HTMLElement>('[data-testid=agenda-view]')!.focus();
});
afterEach(() => (void unmount(cmp), (document.body.innerHTML = '')));

it('x and . change the task once; j goes on', async () => {
  await hold('x');
  expect(w.toggle).toHaveBeenCalledTimes(1);
  await hold('.');
  expect(w.toggle).toHaveBeenCalledTimes(2);
  await hold('j', 1);
  expect(at()).toBe('C');
});

it('Enter held on "Reagendar" opens the date and does not choose it', async () => {
  await press('m');
  await vi.waitFor(() => expect(document.querySelector('[data-testid=item-menu]')).not.toBeNull());
  await press('j');
  await press('j');
  await hold('Enter');
  expect(document.querySelector('[data-testid=date-picker]')).not.toBeNull();
  expect(w.move).not.toHaveBeenCalled();
  expect(onopen).not.toHaveBeenCalled();
});
