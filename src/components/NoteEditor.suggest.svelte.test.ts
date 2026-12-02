// @vitest-environment jsdom
// Editor suggestions (SPEC-PARTE2 §13): the per-mode settings gate the
// popup on typing; a read-only session never gets one.
import { describe, it, expect } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import * as Y from 'yjs';
import { completionStatus, currentCompletions, startCompletion } from '@codemirror/autocomplete';
import type { EditorView } from '@codemirror/view';
import NoteEditor from './NoteEditor.svelte';
import { defaultSettings, suggestionsOn, type EditorSettings } from '../lib/editor-settings.ts';
import type { NoteSummary } from '../lib/types.ts';

const R = Range.prototype as unknown as Record<string, unknown>;
R.getClientRects ??= () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] });
R.getBoundingClientRect ??= () => ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 });

const NOTES: NoteSummary[] = [{ id: 'other', vault_id: 'v', path: 'other.md', title: 'Other', created_at: '', updated_at: '1' }];

function fakeSession(readOnly = false) {
  const ydoc = new Y.Doc();
  const ytext = ydoc.getText('content');
  return { ydoc, ytext, undoManager: new Y.UndoManager(ytext), provider: null, readOnly, vaultID: 'v', noteID: 'me' } as any;
}

async function settle(view: EditorView, ms = 1000): Promise<string | null> {
  const t = Date.now();
  while (completionStatus(view.state) !== 'active' && Date.now() - t < ms) await new Promise((r) => setTimeout(r, 10));
  return completionStatus(view.state);
}

function setup(settings: Partial<EditorSettings>, readOnly = false) {
  const props = $state({ session: fakeSession(readOnly), settings: { ...defaultSettings(), vim: false, ...settings } as EditorSettings, notes: () => NOTES, notePath: () => 'me.md' });
  const target = document.createElement('div');
  document.body.appendChild(target);
  const cmp = mount(NoteEditor, { target, props }) as unknown as { editorView(): EditorView };
  flushSync();
  const view = cmp.editorView();
  const type = (s: string) => {
    const at = view.state.doc.length;
    view.dispatch({ changes: { from: at, insert: s }, selection: { anchor: at + s.length }, userEvent: 'input.type' });
  };
  const clear = () => view.dispatch({ changes: { from: 0, to: view.state.doc.length } });
  return { props, view, type, clear, done: () => { unmount(cmp as never); target.remove(); } };
}

describe('suggestions settings', () => {
  it('suggestionsOn picks the setting of the mode', () => {
    expect(suggestionsOn({ suggestSource: true, suggestLive: false }, 'source')).toBe(true);
    expect(suggestionsOn({ suggestSource: true, suggestLive: false }, 'live')).toBe(false);
  });

  it('Live: on by default; "Sugestões no Live" off stops the popup, Source keeps its own', async () => {
    const t = setup({ editMode: 'live' });
    t.type('[[');
    expect(await settle(t.view, 1000)).toBe('active');
    t.clear();
    t.props.settings = { ...t.props.settings, suggestLive: false };
    flushSync();
    t.type('[[');
    expect(await settle(t.view, 250)).toBeNull();
    t.clear();
    t.props.settings = { ...t.props.settings, editMode: 'source' };
    flushSync();
    t.type('[[');
    expect(await settle(t.view)).toBe('active');
    t.clear();
    t.props.settings = { ...t.props.settings, suggestSource: false };
    flushSync();
    t.type('[[');
    expect(await settle(t.view, 250)).toBeNull();
    // Explicit (⌘K / Ctrl-Space) still opens the link picker.
    startCompletion(t.view);
    expect(await settle(t.view)).toBe('active');
    t.done();
  });

  it('a read-only session never shows the popup', async () => {
    const t = setup({ editMode: 'live' }, true);
    startCompletion(t.view);
    expect(await settle(t.view, 120)).toBeNull();
    t.done();
  });

  it('a bare `/` opens the snippets (line start, list item, after a space) in Live and Source (#12)', async () => {
    for (const editMode of ['live', 'source'] as const) {
      const t = setup({ editMode });
      for (const [text, first] of [['/', 'Tabela'], ['- /', 'Tabela'], ['veja /', 'Link']] as const) {
        t.clear();
        t.type(text);
        expect(await settle(t.view), `${editMode} ${text}`).toBe('active');
        expect(currentCompletions(t.view.state)[0]?.label).toBe(first);
      }
      t.done();
    }
  });
});
