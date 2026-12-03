// @vitest-environment jsdom
// Editor suggestions glue (SPEC-PARTE2 §13): popup keys with vim, the
// per-mode typing gate, and the hand-off between the link picker and
// the lazy providers.
import { describe, it, expect } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { CompletionContext, completionStatus, startCompletion, currentCompletions, selectedCompletionIndex } from '@codemirror/autocomplete';
import { Vim, vim, getCM } from '@replit/codemirror-vim';
import { linkCompletionSource, suggestCompletionSource, linkHelper, type LinkHelperDeps } from './link-helper.ts';
import { SUGGEST_HINT, suggestHint } from './suggest/hint.ts';
import { defaultKeymap } from '@codemirror/commands';
import type { NoteSummary } from './types.ts';

const R = Range.prototype as unknown as Record<string, unknown>;
R.getClientRects ??= () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] });
R.getBoundingClientRect ??= () => ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 });

const note = (id: string, path: string, title: string, updated: string): NoteSummary => ({ id, vault_id: 'v', path, title, created_at: '', updated_at: updated });
const NOTES = [note('a', 'alpha.md', 'Alpha', '2026-01-01'), note('b', 'beta.md', 'Beta', '2026-06-01'), note('c', 'gamma.md', 'Gamma', '2026-03-01')];
const deps: LinkHelperDeps = { notes: () => NOTES, fromPath: () => 'x.md', selfID: () => null };

async function until(cond: () => boolean, ms = 1500): Promise<boolean> {
  const t = Date.now();
  while (!cond()) {
    if (Date.now() - t > ms) return false;
    await new Promise((r) => setTimeout(r, 10));
  }
  return true;
}
function key(view: EditorView, k: string, o: KeyboardEventInit = {}): void {
  const codes: Record<string, number> = { Escape: 27, Tab: 9, Enter: 13, n: 78, p: 80, y: 89 };
  view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: k, keyCode: codes[k] ?? 0, bubbles: true, cancelable: true, ...o }));
}
const insertMode = (v: EditorView) => !!(getCM(v)?.state.vim as { insertMode?: boolean } | undefined)?.insertMode;

describe('link source hand-off', () => {
  const run = (doc: string) => linkCompletionSource(deps)(new CompletionContext(EditorState.create({ doc }), doc.length, false));
  it('[[ with an empty query lists the most recently updated notes first', () => {
    expect(run('[[')!.options.map((o) => o.label)).toEqual(['Beta', 'Gamma', 'Alpha']);
  });
  it('leaves [[note#, [[note|alias and ![[ to the suggestion providers', () => {
    expect(run('[[Alpha#he')).toBeNull();
    expect(run('[[Alpha|al')).toBeNull();
    expect(run('![[al')).toBeNull();
    expect(SUGGEST_HINT.test('[[Alpha#he')).toBe(true);
    expect(SUGGEST_HINT.test('![[al')).toBe(true);
    expect(SUGGEST_HINT.test('just text')).toBe(false);
  });
  it('nothing opens while typed keys are not text (vim NORMAL)', () => {
    const view = new EditorView({ state: EditorState.create({ doc: '[[al #ta' }), parent: document.body });
    const d = { ...deps, typing: () => false, suggest: { vaultID: () => 'v', notes: () => NOTES, selfID: () => null, notePath: () => 'x.md', languages: () => [] } };
    expect(linkCompletionSource(d)(new CompletionContext(view.state, 4, false, view))).toBeNull();
    expect(suggestCompletionSource(d)(new CompletionContext(view.state, 8, false, view))).toBeNull();
    // An explicit request (⌘K, Ctrl-Space) still works.
    expect(linkCompletionSource(d)(new CompletionContext(view.state, 4, true, view))).not.toBeNull();
    view.destroy();
  });
});

describe('per-mode setting gates typing', () => {
  async function typed(activate: boolean): Promise<string | null> {
    const view = new EditorView({ state: EditorState.create({ doc: '', extensions: [linkHelper(deps, { activateOnTyping: activate })] }), parent: document.body });
    view.dispatch({ changes: { from: 0, insert: '[[' }, selection: { anchor: 2 }, userEvent: 'input.type' });
    // The popup's sources load lazily: give "on" room under a loaded CI
    // runner; "off" never opens, so a short wait proves it.
    await until(() => completionStatus(view.state) === 'active', activate ? 3000 : 300);
    const s = completionStatus(view.state);
    view.destroy();
    return s;
  }
  it('on: typing [[ opens the popup; off: it does not', async () => {
    expect(await typed(true)).toBe('active');
    expect(await typed(false)).toBeNull();
  });
});

// As in NoteEditor, a keymap comes before vim(): CodeMirror's keymap
// handler then runs before the vim plugin's keydown.
describe('popup keys with vim', () => {
  it('Esc closes the popup and stays in INSERT; a second Esc leaves INSERT', async () => {
    const view = new EditorView({ state: EditorState.create({ doc: '', extensions: [keymap.of([]), vim(), linkHelper(deps)] }), parent: document.body });
    const cm = getCM(view)!;
    Vim.handleKey(cm as never, 'i', 'user');
    expect(insertMode(view)).toBe(true);
    view.dispatch({ changes: { from: 0, insert: '[[' }, selection: { anchor: 2 }, userEvent: 'input.type' });
    startCompletion(view);
    expect(await until(() => completionStatus(view.state) === 'active')).toBe(true);
    key(view, 'Escape');
    expect(completionStatus(view.state)).toBeNull();
    expect(insertMode(view)).toBe(true);
    key(view, 'Escape');
    expect(insertMode(view)).toBe(false);
    view.destroy();
  });
  it('Ctrl-n / Ctrl-p move, Tab accepts; with the popup closed Ctrl-n is vim\'s', async () => {
    const view = new EditorView({ state: EditorState.create({ doc: '', extensions: [keymap.of([]), vim(), linkHelper(deps)] }), parent: document.body });
    const cm = getCM(view)!;
    Vim.handleKey(cm as never, 'i', 'user');
    view.dispatch({ changes: { from: 0, insert: '[[' }, selection: { anchor: 2 }, userEvent: 'input.type' });
    startCompletion(view);
    expect(await until(() => completionStatus(view.state) === 'active')).toBe(true);
    expect(selectedCompletionIndex(view.state)).toBe(0);
    // CodeMirror ignores popup keys for its interactionDelay (75 ms).
    await new Promise((r) => setTimeout(r, 100));
    key(view, 'n', { ctrlKey: true });
    expect(selectedCompletionIndex(view.state)).toBe(1);
    key(view, 'p', { ctrlKey: true });
    expect(selectedCompletionIndex(view.state)).toBe(0);
    expect(currentCompletions(view.state)[0].label).toBe('Beta');
    key(view, 'Tab');
    expect(view.state.doc.toString()).toBe('[Beta](beta.md)');
    expect(insertMode(view)).toBe(true);
    // Popup closed: Ctrl-n is not taken (vim / the browser get it).
    expect(completionStatus(view.state)).toBeNull();
    const ev = new KeyboardEvent('keydown', { key: 'n', keyCode: 78, ctrlKey: true, bubbles: true, cancelable: true });
    view.contentDOM.dispatchEvent(ev);
    expect(view.state.doc.toString()).toBe('[Beta](beta.md)');
    view.destroy();
  });
});

// Suggestions v2: words and closers are soft (Tab / Ctrl-y only).
describe('soft items (closers)', () => {
  const sdeps: LinkHelperDeps = { ...deps, suggest: { vaultID: () => 'v', notes: () => NOTES, selfID: () => null, notePath: () => 'x.md', languages: () => [], fetch: async () => ({ body: '' }) } };
  async function opened(doc: string): Promise<EditorView> {
    const view = new EditorView({ state: EditorState.create({ doc: '', extensions: [keymap.of(defaultKeymap), linkHelper(sdeps)] }), parent: document.body });
    view.dispatch({ changes: { from: 0, insert: doc }, selection: { anchor: doc.length }, userEvent: 'input.type' });
    expect(await until(() => completionStatus(view.state) === 'active')).toBe(true);
    await new Promise((r) => setTimeout(r, 100));
    return view;
  }
  it('Enter closes the popup and makes the new line', async () => {
    const view = await opened('**bold');
    expect(currentCompletions(view.state)[0].label).toBe('Fechar **');
    key(view, 'Enter');
    expect(view.state.doc.toString()).toBe('**bold\n');
    view.destroy();
  });
  it('Ctrl-y accepts: the closer lands at the caret', async () => {
    const view = await opened('veja [texto');
    key(view, 'y', { ctrlKey: true });
    expect(view.state.doc.toString()).toBe('veja [texto]()');
    expect(view.state.selection.main.head).toBe('veja [texto]('.length);
    view.destroy();
  });
  it('after Esc the same opener stays closed until the caret leaves the line', async () => {
    const view = await opened('**bold');
    key(view, 'Escape');
    expect(completionStatus(view.state)).toBeNull();
    view.dispatch({ changes: { from: 6, insert: 'e' }, selection: { anchor: 7 }, userEvent: 'input.type' });
    await new Promise((r) => setTimeout(r, 150));
    expect(completionStatus(view.state)).toBeNull();
    view.dispatch({ changes: { from: 7, insert: '\n**x' }, selection: { anchor: 11 }, userEvent: 'input.type' });
    expect(await until(() => completionStatus(view.state) === 'active')).toBe(true);
    view.destroy();
  });
  it('with vim, Esc on a soft popup closes it AND leaves INSERT', async () => {
    const view = new EditorView({ state: EditorState.create({ doc: '', extensions: [keymap.of([]), vim(), linkHelper(sdeps)] }), parent: document.body });
    Vim.handleKey(getCM(view)! as never, 'i', 'user');
    view.dispatch({ changes: { from: 0, insert: '**bold' }, selection: { anchor: 6 }, userEvent: 'input.type' });
    expect(await until(() => completionStatus(view.state) === 'active')).toBe(true);
    await new Promise((r) => setTimeout(r, 100));
    key(view, 'Escape');
    expect(completionStatus(view.state)).toBeNull();
    expect(insertMode(view)).toBe(false);
    view.destroy();
  });
  it('the hint follows the sub-toggles', () => {
    expect(suggestHint('**bold', { snippets: false, closers: true, words: false })).toBe(true);
    expect(suggestHint('**bold', { snippets: false, closers: false, words: false })).toBe(false);
    expect(suggestHint('planej', { snippets: false, closers: false, words: true })).toBe(true);
    expect(suggestHint('x /tab', { snippets: true, closers: false, words: false })).toBe(true);
  });
});
