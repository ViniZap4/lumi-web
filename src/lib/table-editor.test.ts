// @vitest-environment jsdom
//
// The table editor in a real CodeMirror + replit vim + y-codemirror.next
// stack over EditorSessions on a fake y-websocket server (a second
// session = a collaborator): Tab / Enter in INSERT, `:table` commands,
// one undo step per gesture, remote edits never undone, and the Live
// Preview grid writing ranged cell edits.

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { EditorView, keymap } from '@codemirror/view';
import { EditorState } from '@codemirror/state';
import { defaultKeymap } from '@codemirror/commands';
import { vim, Vim, getCM } from '@replit/codemirror-vim';
import { yCollab } from 'y-codemirror.next';
import { EditorSession } from './editor-session.svelte.ts';
import { editorKeymap } from './editor-keys.ts';
import { installVimUndo, yUndoExtension, yUndoKeymap, yUndo, yRedo } from './editor-undo.ts';
import { lumiMarkdown } from './markdown-lang.ts';
import { tableContextAt, runTableCommand } from './table-editor.ts';
import { undoUnit } from './undo-unit.ts';
import { tableKeys, inTable } from './table-keys.ts';
import { livePreview, tableGridUndo } from './live-preview.ts';
import { gridOf } from './table-grid.ts';

/** Let the lazily loaded table modules run. */
async function flush(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
}
import { registerVimEx } from './editor-ex.ts';
import { TABLE_CHORDS } from './table-commands.ts';
import { fakeServer, fakeProviderFactory } from '../test/fake-provider.ts';

(Range.prototype as any).getClientRects = () => [];
(Range.prototype as any).getBoundingClientRect = () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 });

const USER = { id: 'u1', username: 'ana', display_name: 'Ana' };
const PEER = { id: 'u2', username: 'bia', display_name: 'Bia' };
const ROOM = 'n1/sync';
const sessions: EditorSession[] = [];
const views: EditorView[] = [];

async function join(user = USER): Promise<EditorSession> {
  const s = new EditorSession('v1', 'n1', 'tk', user, {
    serverUrl: 'https://lumi.test',
    providerFactory: fakeProviderFactory(),
    probeAuth: async () => 'ok',
  });
  sessions.push(s);
  await s.whenSynced();
  return s;
}

function mount(s: EditorSession, o: { vim?: boolean; live?: boolean } = {}): EditorView {
  const useVim = o.vim ?? true;
  installVimUndo();
  registerVimEx();
  const view = new EditorView({
    state: EditorState.create({
      doc: s.ytext.toString(),
      extensions: [
        useVim ? vim({ status: false }) : [],
        lumiMarkdown([]),
        tableKeys((v) => !useVim || !!(getCM(v)?.state.vim as { insertMode?: boolean } | undefined)?.insertMode),
        keymap.of([...yUndoKeymap(useVim), ...editorKeymap(defaultKeymap, useVim)]),
        yUndoExtension(s.undoManager),
        yCollab(s.ytext, s.provider.awareness, { undoManager: false }),
        tableGridUndo.of((v, redo) => (redo ? yRedo(v) : yUndo(v))),
        o.live ? livePreview() : [],
      ],
    }),
    parent: document.body,
  });
  views.push(view);
  return view;
}

function keys(v: EditorView, seq: string): void {
  const cm = getCM(v)!;
  for (const k of seq.match(/<[^>]+>|./g) ?? []) Vim.handleKey(cm, k, 'user');
}
function press(target: EventTarget, k: string, mods: { shift?: boolean; ctrl?: boolean; meta?: boolean } = {}): boolean {
  const ev = new KeyboardEvent('keydown', { key: k, shiftKey: !!mods.shift, ctrlKey: !!mods.ctrl, metaKey: !!mods.meta, bubbles: true, cancelable: true });
  const codes: Record<string, number> = { Tab: 9, Enter: 13, Escape: 27 };
  Object.defineProperty(ev, 'keyCode', { value: codes[k] ?? k.toUpperCase().charCodeAt(0) });
  target.dispatchEvent(ev);
  return ev.defaultPrevented;
}
function typeText(v: EditorView, t: string): void {
  for (const ch of t) {
    const at = v.state.selection.main.head;
    v.dispatch({ changes: { from: at, insert: ch }, selection: { anchor: at + 1 }, userEvent: 'input.type' });
  }
}
const text = (v: EditorView) => v.state.doc.toString();

const DOC = 'intro\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\nend';

beforeEach(() => fakeServer.reset());
afterEach(() => {
  for (const v of views.splice(0)) v.destroy();
  for (const s of sessions.splice(0)) s.destroy();
  fakeServer.reset();
});

describe('Tab / Enter in a table', () => {
  it('vim INSERT: Tab moves and re-aligns as one ranged transaction; normal Tab is vim\'s', async () => {
    fakeServer.seed(ROOM, DOC);
    const s = await join();
    const v = mount(s);
    v.dispatch({ selection: { anchor: DOC.indexOf('a |') + 1 } });
    // NORMAL: Tab is not taken by the table.
    expect(inTable(v)).toBe(true);
    press(v.contentDOM, 'Tab');
    await flush();
    expect(text(v)).toBe(DOC);
    keys(v, 'a');
    press(v.contentDOM, 'Tab');
    await flush();
    expect(text(v)).toBe('intro\n\n| a   | b   |\n| --- | --- |\n| 1   | 2   |\n\nend');
    // The caret is at the end of `b`.
    expect(text(v).slice(v.state.selection.main.head - 1, v.state.selection.main.head)).toBe('b');
    expect(s.ytext.toString()).toBe(text(v));
    // Tab in the last cell appends a row and lands in it.
    press(v.contentDOM, 'Tab');
    await flush();
    press(v.contentDOM, 'Tab');
    await flush();
    press(v.contentDOM, 'Tab');
    await flush();
    expect(text(v)).toBe('intro\n\n| a   | b   |\n| --- | --- |\n| 1   | 2   |\n|     |     |\n\nend');
    typeText(v, 'x');
    expect(text(v)).toContain('| x    |     |');
  });

  it('without vim: Enter goes down and appends a row; outside a table Enter is a newline', async () => {
    fakeServer.seed(ROOM, DOC);
    const s = await join();
    const v = mount(s, { vim: false });
    v.dispatch({ selection: { anchor: DOC.indexOf('1 |') + 1 } });
    press(v.contentDOM, 'Enter');
    await flush();
    expect(text(v)).toBe('intro\n\n| a   | b   |\n| --- | --- |\n| 1   | 2   |\n|     |     |\n\nend');
    v.dispatch({ selection: { anchor: 5 } });
    press(v.contentDOM, 'Enter');
    await flush();
    expect(text(v).startsWith('intro\n\n\n|')).toBe(true);
  });

  it('a table in a code fence or a blockquote is left alone', async () => {
    const src = '```\n| a | b |\n|---|---|\n```\n\n> | q | r |\n> |---|---|\n> | 1 | 2 |\n';
    fakeServer.seed(ROOM, src);
    const s = await join();
    const v = mount(s, { vim: false });
    v.dispatch({ selection: { anchor: src.indexOf('a |') } });
    expect(tableContextAt(v.state, src.indexOf('a |'))).toBeNull();
    const q = src.indexOf('q |');
    expect(tableContextAt(v.state, q)?.nested).toBe(true);
    v.dispatch({ selection: { anchor: q } });
    expect(runTableCommand(v, TABLE_CHORDS.f, (u) => undoUnit.of(u))).toBe(false);
    expect(text(v)).toBe(src);
  });
});

describe('commands and undo', () => {
  it(':table commands are one undo step each and never undo a collaborator', async () => {
    fakeServer.seed(ROOM, DOC);
    const s = await join();
    const peer = await join(PEER);
    const v = mount(s);
    v.dispatch({ selection: { anchor: DOC.indexOf('1 |') } });
    Vim.handleEx(getCM(v) as never, 'table table.col.add right');
    await flush();
    expect(text(v)).toBe('intro\n\n| a   |     | b   |\n| --- | --- | --- |\n| 1   |     | 2   |\n\nend');
    // A collaborator edits the intro meanwhile.
    peer.ytext.insert(0, 'Hi ');
    expect(text(v).startsWith('Hi intro')).toBe(true);
    Vim.handleEx(getCM(v) as never, 'table table.sort desc');
    await flush();
    keys(v, 'u');
    keys(v, 'u');
    expect(text(v)).toBe('Hi ' + DOC);
    keys(v, '<C-r>');
    expect(text(v)).toContain('| a   |     | b   |');
  });

  it('the `<leader>|` maps run table commands only inside a table', async () => {
    const { applyVimConfig } = await import('./vim-config.ts');
    const { defaultSettings } = await import('./editor-settings.ts');
    applyVimConfig(Vim as never, { ...defaultSettings(), vim: true });
    fakeServer.seed(ROOM, DOC);
    const s = await join();
    const v = mount(s);
    v.dispatch({ selection: { anchor: DOC.indexOf('1 |') } });
    keys(v, '<F35>|o');
    await flush();
    expect(text(v)).toBe('intro\n\n| a   | b   |\n| --- | --- |\n| 1   | 2   |\n|     |     |\n\nend');
    keys(v, 'u');
    expect(text(v)).toBe(DOC);
    v.dispatch({ selection: { anchor: 1 } });
    keys(v, '<F35>|o');
    await flush();
    expect(text(v)).toBe(DOC);
  });
});

describe('Live Preview grid', () => {
  // A click loads the grid with a dynamic import; warm it so a cold CI
  // run resolves it within flush().
  beforeAll(async () => {
    await import('./table-live.ts');
  });
  function liveTable(v: EditorView): HTMLElement {
    const w = v.dom.querySelector<HTMLElement>('.cm-lp-table');
    if (!w) throw new Error('no table widget');
    return w;
  }
  function click(el: Element): void {
    el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
  }
  function input(el: HTMLInputElement, value: string): void {
    el.value = value;
    el.setSelectionRange(value.length, value.length);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }

  it('typing in a cell is a ranged edit; one undo step per cell; remote edits re-render other cells', async () => {
    fakeServer.seed(ROOM, DOC);
    const s = await join();
    const peer = await join(PEER);
    const v = mount(s, { vim: true, live: true });
    v.dispatch({ selection: { anchor: 0 } });
    const wrap = liveTable(v);
    const cell = wrap.querySelectorAll('td')[1];
    click(cell);
    await flush();
    const inp = wrap.querySelector<HTMLInputElement>('input.md-grid-input')!;
    expect(inp).not.toBeNull();
    expect(inp.value).toBe('2');
    input(inp, '22');
    input(inp, '22|x');
    expect(text(v)).toBe('intro\n\n| a | b |\n|---|---|\n| 1 | 22\\|x |\n\nend');
    // The cursor never moved into the table: the widget stays.
    expect(v.dom.querySelector('.cm-lp-table')).toBe(wrap);
    expect(wrap.querySelector('input.md-grid-input')).toBe(inp);
    // A collaborator edits the header; the input keeps its value.
    peer.ytext.insert(peer.ytext.toString().indexOf('a |') + 1, 'A');
    expect(text(v)).toContain('| aA | b |');
    expect(wrap.querySelector('th')!.textContent).toBe('aA');
    expect(wrap.querySelector('input.md-grid-input')).toBe(inp);
    expect(inp.value).toBe('22|x');
    // ⌘Z in the cell undoes the whole cell visit, not the peer's edit.
    press(inp, 'z', { meta: true });
    expect(text(v)).toBe('intro\n\n| aA | b |\n|---|---|\n| 1 | 2 |\n\nend');
  });

  it('Tab re-aligns and opens the next cell; Tab at the end adds a row; Esc leaves', async () => {
    fakeServer.seed(ROOM, DOC);
    const s = await join();
    const v = mount(s, { vim: false, live: true });
    v.dispatch({ selection: { anchor: 0 } });
    const wrap = liveTable(v);
    click(wrap.querySelectorAll('td')[1]);
    await flush();
    let inp = wrap.querySelector<HTMLInputElement>('input.md-grid-input')!;
    press(inp, 'Tab');
    await flush();
    expect(text(v)).toBe('intro\n\n| a   | b   |\n| --- | --- |\n| 1   | 2   |\n|     |     |\n\nend');
    inp = gridOf(liveTable(v))!.root.querySelector<HTMLInputElement>('input.md-grid-input')!;
    expect(gridOf(liveTable(v))!.editing).toEqual({ row: 2, col: 0 });
    input(inp, 'novo');
    expect(text(v)).toContain('| novo    |     |');
    press(inp, 'Escape');
    expect(gridOf(liveTable(v))!.editing).toBeNull();
  });

  it('read-only views keep the old click-to-source behaviour', async () => {
    fakeServer.seed(ROOM, DOC);
    const s = await join();
    const v = new EditorView({
      state: EditorState.create({ doc: s.ytext.toString(), extensions: [lumiMarkdown([]), livePreview(), EditorState.readOnly.of(true)] }),
      parent: document.body,
    });
    views.push(v);
    const wrap = liveTable(v);
    click(wrap.querySelector('td')!);
    await flush();
    expect(wrap.querySelector('input')).toBeNull();
    expect(v.state.selection.main.head).toBe(DOC.indexOf('| a'));
  });
});
