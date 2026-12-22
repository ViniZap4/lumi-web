// @vitest-environment jsdom
//
// "Recarregar" pressed while a property is being edited: leaving the field
// sends it, and the reload goes only after the server has it.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';

const h = vi.hoisted(() => ({ answer: (_: { ok: boolean; error?: string }) => {}, set: vi.fn() }));
vi.mock('../../lib/projects/issue-ops.ts', () => ({
  setIssueField: (...a: unknown[]) => (h.set(...a), new Promise((r) => (h.answer = r))),
}));
vi.mock('../../lib/note-content.ts', () => ({ loadNote: async () => ({ content: { frontmatter: { title: 'A', assignee: 'ana' }, body: '' } }) }));
import IssueProps from './IssueProps.svelte';
import { installReloadOffer } from '../../lib/reload-offer.ts';
import { toasts } from '../../lib/toasts.svelte.ts';

const reload = vi.fn();
let cmp: Record<string, any>;
let stop: () => void;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

beforeEach(async () => {
  document.head.innerHTML = '<script type="module" src="/assets/index-old.js"></script>';
  vi.stubGlobal('fetch', async () => new Response('<meta name="application-name" content="lumi" /><script type="module" src="/assets/index-new.js"></script>'));
  stop = installReloadOffer(reload);
  cmp = mount(IssueProps, { target: document.body, props: { vaultID: 'v1', noteID: 'n1', notePath: 'p/a.md', fm: { title: 'A', assignee: 'ana' } } });
  await tick();
  const now = vi.spyOn(Date, 'now').mockReturnValue(1e12);
  window.dispatchEvent(new Event('vite:preloadError'));
  now.mockReturnValue(1e12 + 5000);
  window.dispatchEvent(new Event('vite:preloadError'));
  await vi.waitFor(() => expect(toasts.list).toHaveLength(1));
  now.mockRestore();
  for (let i = 0; i < 20 && !document.querySelector('input'); i++) {
    cmp.key(new KeyboardEvent('keydown', { key: 'e' }));
    cmp.key(new KeyboardEvent('keydown', { key: 'j' }));
    flushSync();
    await tick();
  }
  const input = document.querySelector('input')!;
  await vi.waitFor(() => expect(document.activeElement).toBe(input));
  input.value = '7';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
});
afterEach(() => {
  void unmount(cmp);
  stop();
  toasts.clear();
  reload.mockReset();
  h.set.mockReset();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  document.head.innerHTML = '';
});
const press = () => {
  const t = toasts.list[0];
  toasts.dismiss(t.id);
  t.actions![0].run();
};

it('the last edit is sent and answered before the reload', async () => {
  press();
  await wait(200);
  expect(h.set).toHaveBeenCalledOnce();
  expect(reload).not.toHaveBeenCalled();
  h.answer({ ok: true });
  await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
});

it('refused by the server: it asks instead', async () => {
  press();
  await wait(20);
  h.answer({ ok: false, error: 'não' });
  await vi.waitFor(() => expect(toasts.list.some((t) => t.text.includes('não foi salvo'))).toBe(true));
  expect(reload).not.toHaveBeenCalled();
});
