// @vitest-environment jsdom
//
// The vimrc of the settings screen: an edit made in any way counts as
// unsaved until it is applied, reverted, or the section goes.
import { afterEach, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';

const ed = vi.hoisted(() => ({ change: (_: string) => {} }));
vi.mock('../../lib/vimrc-editor.ts', () => ({
  createVimrcEditor: (_host: HTMLElement, _text: string, o: { onChange: (t: string) => void }) => {
    ed.change = o.onChange;
    return { setText() {}, setDiagnostics() {}, goToLine() {}, destroy() {} };
  },
}));
import VimSection from './VimSection.svelte';
import { editorSettings } from '../../lib/editor-settings.svelte.ts';
import { hasUnsaved } from '../../lib/unsaved.ts';

afterEach(() => editorSettings.reset());

it('vim edits, which are no `input` events, count; a cleared vimrc too', async () => {
  editorSettings.update({ vimrc: 'nmap a b' });
  const target = document.body.appendChild(document.createElement('div'));
  const cmp = mount(VimSection, { target, props: { show: () => true, onsection: () => {} } as never });
  await vi.waitFor(async () => { flushSync(); await tick(); ed.change('nmap a b'); });
  flushSync();
  expect(hasUnsaved()).toBe(false);
  await vi.waitFor(() => { ed.change(''); flushSync(); expect(hasUnsaved()).toBe(true); });
  target.querySelector<HTMLElement>('[data-testid="vimrc-apply"]')!.click();
  flushSync();
  expect(hasUnsaved()).toBe(false);
  ed.change('nmap c d');
  flushSync();
  expect(hasUnsaved()).toBe(true);
  void unmount(cmp);
  expect(hasUnsaved()).toBe(false);
  target.remove();
});
