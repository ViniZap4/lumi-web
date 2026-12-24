// @vitest-environment jsdom
//
// The issue page's typed properties, mounted whole: what goes out as a
// request, and what must not (A-106, prop-3).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import type { Row } from '../../lib/projects2/types.ts';

const book = vi.hoisted(() => ({ fm: {} as Record<string, unknown>, rows: [] as unknown[], body: '# a\n', write: vi.fn() }));
const content = () => ({ id: 'n1', vault_id: 'v1', path: 'Issues/A-1 a.md', frontmatter: { ...book.fm }, body: book.body });
vi.mock('../../lib/api.ts', async (orig) => ({ ...(await orig<object>()), getNoteContent: vi.fn(async () => content()) }));
vi.mock('../../lib/note-content.ts', async (orig) => ({ ...(await orig<object>()), loadNote: vi.fn(async () => ({ content: content(), stale: false })) }));
vi.mock('../../lib/projects2/p2api.ts', async (orig) => ({ ...(await orig<object>()), readProjects: vi.fn(async () => []), readRoadmap: vi.fn(async () => ({ cycles: [], releases: [] })), write: book.write }));
vi.mock('../../lib/projects2/issue-index.ts', async (orig) => ({ ...(await orig<object>()), syncIssueIndex: vi.fn(async () => book.rows), cachedRows: vi.fn(async () => null) }));
vi.mock('../../lib/dates/settings-api.ts', async (orig) => ({ ...(await orig<object>()), getBookSettings: vi.fn(async () => ({ projects: { model: 2 } })) }));
vi.mock('../../lib/props/sources.ts', () => ({ propSchema: async () => ({}), bookMembers: async () => [] }));

import IssuePaneView2 from './IssuePaneView2.svelte';
import PanelBodyEditor from '../PanelBodyEditor.svelte';
import { notes } from '../../lib/notes.svelte.ts';
import { noteProps } from '../../lib/props/placement.svelte.ts';

const EP = Element.prototype as any;
(HTMLCanvasElement.prototype as any).getContext = () => null;
(globalThis as any).CSS ??= { escape: (x: string) => x };
EP.scrollIntoView ??= () => {};
EP.animate = () => ({ cancel() {}, finish() {}, play() {}, finished: Promise.resolve(), onfinish: null });
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;

const summary = (updated_at: string) => ({ id: 'n1', vault_id: 'v1', path: 'Issues/A-1 a.md', title: 'a', created_at: '', updated_at }) as never;
let cmp: Record<string, unknown> | null = null;
beforeEach(() => {
  book.write.mockReset().mockResolvedValue({ changeset: 'cs1', results: [{ ok: true, result: {} }] });
  book.rows = [{ path: 'Issues/A-1 a.md', key: 'A-1', title: 'a', type: 'task', status: 'todo', category: 'todo', rank: 'K', projects: [] } satisfies Row];
  notes.list = [summary('1')];
  noteProps.setOpen('note', true);
});
afterEach(() => {
  if (cmp) void unmount(cmp);
  cmp = null;
  noteProps.setOpen('note', false);
  document.body.innerHTML = '';
});
const editor = () => document.querySelector<HTMLElement>('[data-testid=prop-editor]');
async function open(id: string): Promise<void> {
  cmp = mount(IssuePaneView2, { target: document.body, props: { view: 'issue', vaultID: 'v1', noteID: 'n1', notePath: 'Issues/A-1 a.md', body: '# a\n', active: true, openLink: vi.fn(), acquireSession: async () => '', releaseSession: vi.fn() } });
  const value = await vi.waitFor(() => {
    flushSync();
    const el = document.querySelector<HTMLElement>(`[data-prow-id="${id}"] .pv`);
    expect(el).toBeTruthy();
    return el!;
  }, 10_000);
  value.click();
  await vi.waitFor(() => (flushSync(), expect(editor()?.contains(document.activeElement)).toBe(true)), 10_000);
}
async function enter(): Promise<void> {
  document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  await tick();
  await new Promise((r) => setTimeout(r, 0));
  flushSync();
}

describe('the issue page', () => {
  it.each(['status', 'type'])('A-106: %s, Enter, Enter: no request goes out', async (id) => {
    await open(id);
    await enter();
    expect(editor()).toBe(null);
    expect(book.write).not.toHaveBeenCalled();
  });

  it('prop-3: one person becomes two while the editor is open: Enter writes nothing', async () => {
    book.fm = { revisor: '@ana' };
    await open('revisor');
    expect(document.querySelectorAll('[data-testid=prop-chip]')).toHaveLength(0);
    book.fm = { revisor: ['@ana', '@bia'] };
    notes.list = [summary('2')];
    await vi.waitFor(() => (flushSync(), expect(document.querySelectorAll('[data-testid=prop-chip]')).toHaveLength(2)), 10_000);
    await vi.waitFor(() => expect(editor()!.contains(document.activeElement)).toBe(true));
    await enter();
    expect(editor()).toBe(null);
    expect(book.write).not.toHaveBeenCalled();
  });

  it('a row that was chosen does go out, once', async () => {
    await open('status');
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    await enter();
    expect(book.write).toHaveBeenCalledTimes(1);
  });

  it('A-116: x held on a task in the side panel writes once', async () => {
    book.body = '# a\n\n- [ ] Roteiro\n- [ ] Som\n';
    cmp = mount(IssuePaneView2, { target: document.body, props: { view: 'issue', vaultID: 'v1', noteID: 'n1', notePath: 'Issues/A-1 a.md', body: book.body, active: true, openLink: vi.fn(), acquireSession: async () => '', releaseSession: vi.fn(), bodyEditor: PanelBodyEditor } as never });
    await vi.waitFor(() => (flushSync(), expect(document.querySelector('.pd input[data-task]')).toBeTruthy()), 10_000);
    const root = document.querySelector<HTMLElement>('.pd')!;
    root.focus();
    const press = async (key: string, repeat = false) => {
      root.dispatchEvent(new KeyboardEvent('keydown', { key, repeat, bubbles: true, cancelable: true }));
      flushSync();
      await new Promise((r) => setTimeout(r, 0));
    };
    for (let i = 0; i < 30 && !root.querySelector('li.pd-cur')?.textContent?.includes('Roteiro'); i++) await press('j', i > 0);
    expect(root.querySelector('li.pd-cur')?.textContent).toContain('Roteiro');
    await press('x');
    for (let i = 0; i < 8; i++) await press('x', true);
    await vi.waitFor(() => expect(book.write).toHaveBeenCalled(), 5000);
    await new Promise((r) => setTimeout(r, 50));
    expect(book.write).toHaveBeenCalledTimes(1);
    book.body = '# a\n';
  });

  it('A-116: d held on the full page removes no property', async () => {
    book.fm = { revisor: '@ana' };
    await open('revisor');
    await enter();
    const page = document.querySelector<HTMLElement>('[data-testid=issue2-view]')!;
    const press = (key: string, repeat = false) => (page.dispatchEvent(new KeyboardEvent('keydown', { key, repeat, bubbles: true, cancelable: true })), flushSync());
    press('d');
    for (let i = 0; i < 8; i++) press('d', true);
    await new Promise((r) => setTimeout(r, 30));
    expect(book.write).not.toHaveBeenCalled();
    await new Promise((r) => setTimeout(r, 820));
    press('d');
    press('d');
    await vi.waitFor(() => expect(book.write).toHaveBeenCalledTimes(1));
    book.fm = {};
  });
});
