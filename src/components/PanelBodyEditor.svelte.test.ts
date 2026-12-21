// @vitest-environment jsdom
//
// The side panel's body, Reading first (SPEC-QUADRO-VIVO §11): it opens
// rendered with no editor mounted; `e` / `i` / `a` (panel.editBody) mount
// the live editor (NoteEditor over the pooled session, frontmatter hidden)
// with the caret on the first paragraph's last character; `Esc` in idle
// Normal unmounts it, releases the session and keeps the caret; a click
// on a link never enters; a first H1 that repeats the title is not
// rendered (panelBodySource, the panel's reading source); an unmount or a
// note change during entry never keeps the pooled session.

import { describe, it, expect, afterEach, vi } from 'vitest';
import { mount, unmount, flushSync, tick, createRawSnippet } from 'svelte';
import * as Y from 'yjs';

const doc = new Y.Doc();
const ytext = doc.getText('t');
const release = vi.fn();
const acquire = vi.fn();
let gate: Promise<void> | null = null;
const sess = $state({ over: false });
const session = { vaultID: 'v', noteID: 'n', ytext, ydoc: doc, undoManager: new Y.UndoManager(ytext), provider: null, editable: true, readOnly: false, stopped: false, lineageConflict: null };
vi.mock('../lib/editor-boot.ts', () => ({
  acquireEditorSession: vi.fn(async () => {
    acquire();
    if (gate) await gate;
    return session;
  }),
  editorPool: { release: (...a: unknown[]) => release(...a) },
  sessionOver: () => sess.over,
  bindingOf: () => 'scope',
}));

import PanelBodyEditor from './PanelBodyEditor.svelte';
import { panel } from '../lib/panel.svelte.ts';
import { editorSettings } from '../lib/editor-settings.svelte.ts';
import { renderMarkdown } from '../lib/markdown.ts';
import { panelBodySource } from '../lib/panel-body.ts';

const R = Range.prototype as unknown as Record<string, unknown>;
R.getClientRects ??= () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] });
R.getBoundingClientRect ??= () => ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 });

const TEXT = '---\ntitle: X\n---\n# X\n\nhello world.\n\n- [ ] a [l](b.md)\n';
const BODY = '# X\n\nhello world.\n\n- [ ] a [l](b.md)\n';

let cmp: Record<string, any> | null = null;
let props: Record<string, any> = {};
let target: HTMLElement;
const onlink = vi.fn();
const onleave = vi.fn();
async function settle(n = 6): Promise<void> {
  for (let i = 0; i < n; i++) {
    await tick();
    await new Promise((r) => setTimeout(r, 0));
  }
  flushSync();
}
afterEach(() => {
  if (cmp) unmount(cmp);
  cmp = null;
  target?.remove();
  release.mockClear();
  gate = null;
  acquire.mockClear();
  onlink.mockClear();
  onleave.mockClear();
});

async function open(o: { readOnly?: boolean; title?: string; body?: string } = {}) {
  editorSettings.update({ vim: true });
  ytext.delete(0, ytext.length);
  ytext.insert(0, TEXT);
  target = document.createElement('div');
  document.body.appendChild(target);
  const body = o.body ?? BODY;
  const title = o.title ?? 'X';
  // The panel's reading view renders panelBodySource (IssuePaneView2).
  const reading = createRawSnippet(() => ({
    render: () => `<div class="lumi-prose">${renderMarkdown(panelBodySource(body, '', title))}</div>`,
    setup: (el: Element) => {
      el.addEventListener('click', (e) => {
        const a = (e.target as HTMLElement).closest('a[href]');
        if (!a) return;
        e.preventDefault();
        onlink(a.getAttribute('href'), e);
      });
    },
  }));
  const p = $state({ vaultID: 'v', noteID: 'n', body, title, readOnly: !!o.readOnly, onleave, reading });
  props = p;
  cmp = mount(PanelBodyEditor, { target, props: p });
  await settle();
}
async function mounted(): Promise<void> {
  await vi.waitFor(() => expect(target.querySelector('.cm-editor')).not.toBeNull(), { timeout: 5000 });
  await settle();
}
const view = () => (target.querySelector('.cm-editor') as HTMLElement | null);
async function cmView() {
  const { EditorView } = await import('@codemirror/view');
  return EditorView.findFromDOM(view()!)!;
}
async function esc(): Promise<void> {
  const v = await cmView();
  v.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  await settle();
}

describe('N4: a session that is over', () => {
  it('lets go without publishing its text, and joins again', async () => {
    await open();
    panel.editBody();
    await mounted();
    expect(acquire).toHaveBeenCalledTimes(1);
    let end!: () => void;
    gate = new Promise((r) => (end = r));
    sess.over = true;
    await settle();
    expect(release).toHaveBeenCalledTimes(1);
    expect(onleave).not.toHaveBeenCalled();
    expect(view()).toBeNull();
    expect(acquire).toHaveBeenCalledTimes(2);
    sess.over = false;
    end();
    await mounted();
  });
});

describe('PanelBodyEditor: Reading first', () => {
  it('opens in Reading: rendered, no editor mounted, no session taken', async () => {
    await open();
    expect(target.querySelector('[data-reading="true"]')?.textContent).toContain('hello world.');
    expect(target.querySelector('.cm-editor')).toBeNull();
    expect(target.querySelector('[data-testid="panel-body-editor"]')).toBeNull();
    expect(acquire).not.toHaveBeenCalled();
  });

  it('hides a first H1 that repeats the title, keeps a different one', async () => {
    await open();
    expect(target.querySelector('h1')).toBeNull();
    unmount(cmp!);
    target.remove();
    await open({ title: 'Outra coisa' });
    expect(target.querySelector('h1')?.textContent).toContain('X');
  });

  it('a click on a link follows it without entering the editor', async () => {
    await open();
    target.querySelector<HTMLAnchorElement>('a[href]')!.click();
    await settle();
    expect(onlink).toHaveBeenCalledWith('b.md', expect.anything());
    expect(target.querySelector('.cm-editor')).toBeNull();
  });

  it('i enters the live editor in Insert on the first paragraph, frontmatter hidden', async () => {
    await open();
    panel.editBody('insert');
    await mounted();
    expect(target.querySelector('[data-testid="panel-body-editor"] .cm-editor')).not.toBeNull();
    const v = await cmView();
    // Insert at the default landing writes after the paragraph's last character.
    expect(v.state.selection.main.head).toBe(TEXT.indexOf('world.') + 6);
    const { getCM } = await import('@replit/codemirror-vim');
    expect((getCM(v)!.state.vim as { insertMode?: boolean }).insertMode).toBe(true);
    expect(v.contentDOM.textContent).not.toContain('title: X');
    // Typing lands at once as a ranged edit (no save step).
    v.dispatch({ changes: { from: v.state.selection.main.head, insert: '!' } });
    expect(ytext.toString()).toContain('hello world.!');
  });

  it('Esc leaves Insert first, then idle Normal returns to Reading and keeps the caret', async () => {
    await open();
    panel.editBody('insert');
    await mounted();
    await esc();
    expect(target.querySelector('.cm-editor')).not.toBeNull();
    const v = await cmView();
    v.dispatch({ selection: { anchor: TEXT.indexOf('hello') + 2 } });
    await esc();
    expect(target.querySelector('.cm-editor')).toBeNull();
    expect(target.querySelector('[data-reading="true"]')).not.toBeNull();
    expect(release).toHaveBeenCalledTimes(1);
    expect(onleave).toHaveBeenCalledTimes(1);
    expect(onleave.mock.calls[0][0]).toBe(TEXT.slice(TEXT.indexOf("# X")));
    panel.editBody('normal');
    await mounted();
    expect((await cmView()).state.selection.main.head).toBe(TEXT.indexOf('hello') + 2);
  });

  it('an unmount during entry releases the session and mounts nothing', async () => {
    await open();
    let open_!: () => void;
    gate = new Promise((r) => (open_ = r));
    panel.editBody('insert');
    await settle();
    expect(acquire).toHaveBeenCalledTimes(1);
    unmount(cmp!);
    cmp = null;
    open_();
    await settle(12);
    expect(release).toHaveBeenCalledTimes(1);
    expect(target.querySelector('.cm-editor')).toBeNull();
  });

  it('another note during entry releases the session and never mounts the old note', async () => {
    await open();
    let open_!: () => void;
    gate = new Promise((r) => (open_ = r));
    panel.editBody('normal');
    await settle();
    props.noteID = 'other';
    flushSync();
    open_();
    await settle(12);
    expect(release).toHaveBeenCalledTimes(1);
    expect(target.querySelector('.cm-editor')).toBeNull();
  });

  it('a read-only body never mounts the editor', async () => {
    await open({ readOnly: true });
    panel.editBody('insert');
    await settle(12);
    expect(target.querySelector('.cm-editor')).toBeNull();
    expect(acquire).not.toHaveBeenCalled();
  });
});
