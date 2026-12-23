// @vitest-environment jsdom
//
// `?` in the settings while the help's chunk does not come.

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import SettingsView from './SettingsView.svelte';
import { uiState } from '../lib/uistate.svelte.ts';

const gate = vi.hoisted(() => ({ fail: (_e: Error) => {}, wait: null as Promise<never> | null }));
vi.mock('../components/HelpOverlay.svelte', () => (gate.wait = new Promise<never>((_r, no) => (gate.fail = no))));

async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) {
    flushSync();
    await tick();
    await new Promise((r) => setTimeout(r, 0));
  }
}
async function key(k: string): Promise<void> {
  (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  await settle();
}
const row = () => document.querySelector<HTMLElement>('.srow.cursor')!.dataset.row;

let target: HTMLElement;
let cmp: Record<string, unknown>;
beforeEach(async () => {
  target = document.createElement('div');
  document.body.appendChild(target);
  uiState.openSettings('keyboard.legend');
  cmp = mount(SettingsView, { target });
  await settle();
});
afterEach(() => {
  void unmount(cmp);
  uiState.closeSettings();
  target.remove();
});

it('the keys wait for it; Esc gives them back, and so does a failed load', async () => {
  const at = row();
  await key('?');
  await key('k');
  expect(row()).toBe(at);
  await key('Escape');
  expect(uiState.settings).toBeTruthy();
  await key('k');
  expect(row()).not.toBe(at);

  const next = row();
  await key('?');
  await key('j');
  expect(row()).toBe(next);
  gate.fail(new Error('chunk'));
  await settle();
  await key('j');
  expect(row()).toBe(at);
});
