// @vitest-environment jsdom
//
// Reading a table: a drag over a cell selects its text to copy; only a plain
// click edits the cell.
import { afterEach, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import MarkdownView from './MarkdownView.svelte';
import { renderBlocks } from '../lib/markdown.ts';

const source = '| A | B |\n|---|---|\n| um | dois |\n';
let cmp: Record<string, unknown>;
afterEach(() => {
  getSelection()!.removeAllRanges();
  void unmount(cmp);
});

it('a drag that selects text does not start editing; a click does', async () => {
  cmp = mount(MarkdownView, { target: document.body, props: { blocks: renderBlocks(source), source, ontableedit: vi.fn() } });
  flushSync();
  const cell = [...document.querySelectorAll('td')].find((c) => c.textContent === 'dois')!;
  const input = () => document.querySelector('.md-grid-input');
  getSelection()!.selectAllChildren(cell);
  cell.click();
  await new Promise((r) => setTimeout(r, 500));
  expect(input()).toBeNull();
  getSelection()!.removeAllRanges();
  cell.click();
  await vi.waitFor(() => expect(input()).not.toBeNull(), { timeout: 10_000 });
});
