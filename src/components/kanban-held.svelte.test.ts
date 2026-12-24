// @vitest-environment jsdom
//
// The board note: a held key writes once; the keys that move the cursor go on.

import { afterEach, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import KanbanBoard from './kanban/KanbanBoard.svelte';
import { memoryLiveText } from '../lib/live-text.ts';

const EP = Element.prototype as unknown as Record<string, unknown>;
EP.getAnimations ??= () => [];
EP.animate ??= () => ({ cancel() {}, finish() {}, play() {}, finished: Promise.resolve() });

const BOARD = '## Todo\n\n- [ ] alpha\n- [ ] beta\n- [ ] gamma\n\n## Doing\n\n## Done\n\n%% kanban:settings\n```\n{"kanban-plugin":"board"}\n```\n%%';
let cmp: Record<string, unknown> | null = null;
let target: HTMLElement;
let doc: ReturnType<typeof memoryLiveText>;

async function settle(): Promise<void> {
  for (let i = 0; i < 4; i++) {
    await tick();
    await new Promise((r) => setTimeout(r, 0));
  }
  flushSync();
}
async function open(): Promise<void> {
  target = document.createElement('div');
  document.body.appendChild(target);
  doc = memoryLiveText(BOARD);
  cmp = mount(KanbanBoard, { target, props: { doc } });
  await settle();
  // What the first press loads is there before a key is held.
  await hold('x', 0);
  await vi.waitFor(() => expect(text()).toContain('- [x] alpha'), { timeout: 20_000 });
  await hold('x', 0);
  await vi.waitFor(() => expect(text()).toContain('- [ ] alpha'), { timeout: 20_000 });
}
async function hold(k: string, n = 11): Promise<void> {
  const root = target.querySelector('[data-testid="kanban-board"]')!;
  for (let i = 0; i <= n; i++) {
    root.dispatchEvent(new KeyboardEvent('keydown', { key: k, repeat: i > 0, bubbles: true, cancelable: true }));
    await settle();
  }
}
const text = (): string => doc.read();
const lane = (name: string): string => text().split('## ' + name)[1]!.split('\n## ')[0]!.split('%%')[0]!;

afterEach(async () => {
  if (cmp) await unmount(cmp);
  cmp = null;
  target.remove();
});

it('B-99: x held completes the card once', async () => {
  await open();
  await hold('x');
  expect(text()).toContain('- [x] alpha');
  expect(text()).toContain('- [ ] beta');
});

it('B-99: L held moves the card by one lane', async () => {
  await open();
  await hold('L');
  expect(lane('Doing')).toContain('alpha');
  expect(lane('Done')).not.toContain('alpha');
});

it('B-99: j held walks on, and the next x is for the card it stopped at', async () => {
  await open();
  await hold('j', 1);
  await hold('x');
  expect(text()).toContain('- [x] gamma');
  expect(text()).toContain('- [ ] alpha');
});
