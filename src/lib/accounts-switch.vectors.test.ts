// @vitest-environment jsdom
//
// SPEC-KEYMAP §4.15, `Space u` (LUMI-363): every shared case that no other
// runner takes, through production code. The shell contexts and Início go
// through the palette the Space leader opens, with their real command lists;
// the editor through NoteEditor's own Space handling. Skips without spec/.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import * as Y from 'yjs';
import CommandPalette from '../components/CommandPalette.svelte';
import NoteEditor from '../components/NoteEditor.svelte';
import HomeView from '../views/HomeView.svelte';
import { paletteCommands } from '../views/vault/palette-commands.ts';
import type { Workspace } from '../views/vault/workspace.svelte.ts';
import { setCommandRunner } from './cmdline.ts';
import { defaultSettings, type EditorSettings } from './editor-settings.ts';
import { pickerKey } from './projects2/nav/picker-keys.ts';
import { uiState } from './uistate.svelte.ts';

interface Case {
  id: string;
  context: string;
  keys: string[];
  expect: { command: string | null };
  changes_for?: string[];
}
const doc = Object.values({
  ...import.meta.glob('/spec/vectors/keymap/keymap.cases.json', { eager: true, import: 'default' }),
  ...import.meta.glob('../../../spec/vectors/keymap/keymap.cases.json', { eager: true, import: 'default' }),
})[0] as { cases: Case[] } | undefined;
const cases = (doc?.cases ?? []).filter((c) => c.expect.command === 'accounts.switch' && !(c.changes_for ?? []).includes('web') && c.context !== 'projects2');

const P = Element.prototype as unknown as Record<string, unknown>;
P.animate ??= () => ({ cancel() {}, finish() {}, onfinish: null, finished: Promise.resolve(), play() {}, pause() {} });
P.getAnimations ??= () => [];
const R = Range.prototype as unknown as Record<string, unknown>;
R.getClientRects ??= () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] });
R.getBoundingClientRect ??= () => ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 });

let target: HTMLElement;
let mounted: Record<string, unknown>[] = [];
beforeEach(() => {
  uiState.accountSwitcher = false;
  target = document.body.appendChild(document.createElement('div'));
});
afterEach(() => {
  for (const c of mounted) unmount(c);
  mounted = [];
  target.remove();
});
const until = async (f: () => boolean) => {
  for (let i = 0; i < 200 && !f(); i++) {
    await tick();
    await new Promise((r) => setTimeout(r, 10));
  }
};
function type(root: ParentNode, text: string): void {
  const input = root.querySelector<HTMLInputElement>('[data-testid="palette"] input')!;
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
}

/** The book shell's list, against a workspace that answers anything. */
const any: object = new Proxy(function () {}, { get: (_t, k) => (k === Symbol.iterator || k === 'then' ? undefined : any), apply: () => undefined });
const ws = new Proxy({}, { get: (_t, k) => (k === 'pane' ? 'note' : k === 'primaryViews' ? [] : any) }) as unknown as Workspace;
function shellPalette(fromLeader: boolean): void {
  mounted.push(mount(CommandPalette, { target, props: { commands: paletteCommands(ws), fromLeader, onclose: () => {} } }));
  flushSync();
}

function editor(body: string) {
  const ydoc = new Y.Doc();
  const ytext = ydoc.getText('content');
  ytext.insert(0, body);
  const session = { ydoc, ytext, undoManager: new Y.UndoManager(ytext), provider: null };
  const cmp = mount(NoteEditor, { target, props: { session: session as never, settings: { ...defaultSettings(), vim: true, editMode: 'source' } as EditorSettings } }) as unknown as { editorView(): import('@codemirror/view').EditorView };
  mounted.push(cmp as never);
  flushSync();
  const view = cmp.editorView();
  view.focus();
  const press = (k: string) => {
    view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: k === '<Space>' ? ' ' : k, bubbles: true, cancelable: true }));
    flushSync();
  };
  return { view, ytext, press };
}

describe.skipIf(!doc)('keymap vectors: Space u', () => {
  it('takes exactly the 11 cases no other runner has', () => expect(cases.length).toBe(11));
  for (const c of cases) {
    it(c.id, async () => {
      const keys = c.keys.slice(1);
      expect(c.keys[0]).toBe('<Space>');
      if (c.context.startsWith('editor.')) {
        const ran: string[] = [];
        const off = setCommandRunner((id) => (ran.push(id), true));
        const { ytext, press } = editor('Ab cd');
        if (c.context === 'editor.visual') press('v');
        for (const k of c.keys) press(k);
        off();
        expect(ran).toEqual(['account-switch']);
        expect(paletteCommands(ws).find((x) => x.id === 'account-switch')).toBeTruthy();
        expect(ytext.toString()).toBe('Ab cd');
        return;
      }
      if (c.context === 'home') {
        mounted.push(mount(HomeView, { target }));
        await tick();
        window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
        await until(() => !!target.querySelector('[data-testid="palette"]'));
      } else shellPalette(true);
      type(target, keys.join(''));
      expect(uiState.accountSwitcher).toBe(true);
    });
  }
});

describe('`u` in the palette is a search unless Space opened it', () => {
  it('⌘K, a click: it filters', () => {
    shellPalette(false);
    type(target, 'u');
    expect(uiState.accountSwitcher).toBe(false);
  });
  it('Space, then text, then only `u`: it filters', () => {
    shellPalette(true);
    type(target, 'x');
    type(target, '');
    type(target, 'u');
    expect(uiState.accountSwitcher).toBe(false);
  });
});

describe('VISUAL keeps vim: every other key after Space replays it', () => {
  it('Space y yanks one character further, as vim does', () => {
    const { view, press } = editor('Ab cd');
    press('v');
    press('<Space>');
    press('y');
    expect(view.state.selection.main.empty).toBe(true); // y ran and left VISUAL
    expect(view.state.doc.toString()).toBe('Ab cd');
  });
});

describe('the picker', () => {
  const x = { key: 'x', ctrlKey: false, metaKey: false, altKey: false };
  it('`x` means nothing without an account under the cursor', () => {
    expect(pickerKey(x, { query: false })).toBeNull();
    expect(pickerKey(x, { query: false, row: 'group' })).toBeNull();
    expect(pickerKey(x, { query: true, row: 'account' })).toBeNull();
    expect(pickerKey(x, { query: false, row: 'account' })).toEqual({ command: 'accounts.signout' });
  });
});
