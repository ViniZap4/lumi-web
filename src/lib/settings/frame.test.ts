// @vitest-environment jsdom
//
// What the settings screen covers is out of reach; the bar and the toasts,
// which are seen over it, are not.
import { afterEach, expect, it, vi } from 'vitest';
import { coverView } from './frame.ts';

let undo = () => {};
afterEach(() => {
  undo();
  document.body.innerHTML = '';
});
const q = (s: string) => document.querySelector<HTMLElement>(s)!;
const reachable = (s: string) => !q(s).closest('[inert]') && !q(s).inert && !(q(s).parentElement as HTMLElement).inert;

it('a toast over the settings can be pressed; the note under them cannot', async () => {
  document.body.innerHTML = '<div class="vault-home"><header class="topbar"><button id="bar"></button></header><main><button id="note"></button></main><div class="toast-stack"><button id="ask"></button></div></div><section id="settings"></section>';
  undo = coverView(q('#settings'), () => true);
  expect(['#bar', '#note', '#ask'].map(reachable)).toEqual([true, false, true]);
  const pressed = vi.fn();
  q('#ask').addEventListener('click', pressed);
  q('#ask').click();
  expect(pressed).toHaveBeenCalledOnce();

  // The view underneath changes: the same for the new one.
  const next = document.createElement('div');
  next.className = 'home-view';
  next.innerHTML = '<main><button id="note2"></button></main><div class="toast-stack"><button id="ask2"></button></div>';
  document.body.append(next);
  await new Promise((r) => setTimeout(r, 0));
  expect(['#note2', '#ask2'].map(reachable)).toEqual([false, true]);

  undo();
  expect(reachable('#note')).toBe(true);
});
