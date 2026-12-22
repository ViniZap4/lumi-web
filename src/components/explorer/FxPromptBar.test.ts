// @vitest-environment jsdom
//
// A rename or a move can fail after the explorer closed (the server asked
// for a pause): the prompt that would show why is gone, so a toast does.
import { beforeEach, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import FxPromptBar from './FxPromptBar.svelte';
import { toasts } from '../../lib/toasts.svelte.ts';

beforeEach(() => toasts.clear());

function open() {
  let fail = (_: Error): void => {};
  const run = () => new Promise<void>((_, no) => (fail = no));
  const target = document.body.appendChild(document.createElement('div'));
  const bar = mount(FxPromptBar, { target, props: { prompt: { kind: 'create', text: 'nota' }, dir: '', busy: false, run, ondone: () => {} } });
  flushSync();
  const sent = (bar as unknown as { submit(): Promise<void> }).submit();
  return { target, bar, sent, fail: (m: string) => fail(new Error(m)) };
}

it('open: the error is in the prompt', async () => {
  const p = open();
  p.fail('Sem permissão.');
  await p.sent;
  flushSync();
  expect(p.target.textContent).toContain('Sem permissão.');
  expect(toasts.list).toEqual([]);
  await unmount(p.bar);
});
it('closed meanwhile: the error is a toast', async () => {
  const p = open();
  await unmount(p.bar);
  p.fail('Sem permissão.');
  await p.sent;
  expect(toasts.list).toMatchObject([{ text: 'Sem permissão.', tone: 'warn' }]);
});
