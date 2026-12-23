// @vitest-environment jsdom
//
// A dialog owns the keyboard from the moment it is asked for: no key that
// follows runs a command of the view behind it.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import LateDialogHost from '../test/LateDialogHost.svelte';
import AccountSwitcher from '../components/AccountSwitcher.svelte';
import FederationJoinModal from '../components/FederationJoinModal.svelte';
import HelpOverlay from '../components/HelpOverlay.svelte';
import LinksDialog from '../components/LinksDialog.svelte';
import SyncStatusPanel from '../components/SyncStatusPanel.svelte';
import TemplateDialog from '../components/TemplateDialog.svelte';
import ThemePickerModal from '../components/ThemePickerModal.svelte';
import VaultCreateModal from '../components/VaultCreateModal.svelte';
import LoginView from '../views/LoginView.svelte';
import type { Book } from './books-model.ts';
import { typeEarly } from './dialog-focus.svelte.ts';

const onclose = (): void => {};
const book: Book = { id: 'b', name: 'B', kind: 'bound', server_url: 'https://a.example', account: 'ana', vault_id: 'v', sort: 0, added_at: '2026-01-01T00:00:00Z', last_opened_at: null };
const moveAll = { kind: 'moveAll', label: 'a.md', links: 1, notes: 1, busy: false, error: null, resolve() {} };

/** name, component, props, where the focus starts */
const DIALOGS: [string, any, object, string][] = [
  ['new book', VaultCreateModal, { onclose }, 'input[required]'],
  ['connect a book', FederationJoinModal, { onclose, onJoined() {} }, 'input[type="url"]'],
  ['add account', LoginView, { embedded: true, presetServer: null, presetUsername: null, ondone() {}, oncancel() {} }, 'input'],
  ['accounts', AccountSwitcher, {}, 'input'],
  ['help', HelpOverlay, { leader: ' ', onclose }, '[role="dialog"]'],
  ['themes', ThemePickerModal, {}, '.theme-row'],
  ['new note from a template', TemplateDialog, { state: { mode: 'new', folder: '', vaultID: 'v' }, onpick: async () => null, onclose }, 'input'],
  ['insert a template', TemplateDialog, { state: { mode: 'insert', vaultID: 'v' }, onpick: async () => null, onclose }, 'input'],
  ['update links', LinksDialog, { dialog: moveAll, onclose }, 'button'],
  ['sync details', SyncStatusPanel, { book, status: { state: 'up_to_date' }, onclose, ondismiss: onclose }, '.panel'],
];

let row: HTMLButtonElement;
let cmp: Record<string, unknown> | null = null;
const target = (): HTMLElement => document.querySelector('main')!;

beforeEach(() => {
  document.body.innerHTML = '<button id="row">a row of the view behind</button><main></main>';
  row = document.querySelector('#row')!;
  row.focus();
});
afterEach(() => {
  if (cmp) void unmount(cmp);
  cmp = null;
});

describe('focus is inside before the next key, though the view behind had it', () => {
  it.each(DIALOGS)('%s', async (_name, Dialog, props, start) => {
    cmp = mount(Dialog, { target: target(), props: props as any });
    flushSync();
    // No timer in between: a key event cannot come before this.
    await tick();
    await tick();
    const el = document.activeElement!;
    expect(target().contains(el)).toBe(true);
    expect(el.matches(start)).toBe(true);
  });

  it.each([['new book', VaultCreateModal], ['connect a book', FederationJoinModal]] as [string, any][])('%s gives it back on close', (_n, Dialog) => {
    cmp = mount(Dialog, { target: target(), props: { onclose } });
    flushSync();
    expect(document.activeElement).not.toBe(row);
    void unmount(cmp!);
    cmp = null;
    flushSync();
    expect(document.activeElement).toBe(row);
  });
});

describe('typeEarly: what was typed while the dialog loaded', () => {
  const field = (html = '<div role="dialog"><input></div>'): HTMLInputElement => {
    target().innerHTML = html;
    const el = target().querySelector('input')!;
    el.focus();
    return el;
  };
  it('goes into its text field, as typed', () => {
    const el = field();
    const oninput = vi.fn();
    el.addEventListener('input', oninput);
    typeEarly(['P', 'e', 'x', 'Backspace', 's']);
    expect(el.value).toBe('Pes');
    expect(oninput).toHaveBeenCalledTimes(1);
  });
  it('stops at Enter or Tab: nothing is sent that nobody saw', () => {
    const el = field();
    typeEarly(['a', 'Tab', 'b', 'Enter']);
    expect(el.value).toBe('a');
  });
  it.each([[['a', 'b', 'Backspace', 'c'], 'ac'], [['a', 'Unidentified', 'b'], ''], [['a', 'Enter'], '']])('a password is typed whole or not at all: %j', (keys, value) => {
    const el = field('<div role="dialog"><input type="password"></div>');
    typeEarly(keys);
    expect(el.value).toBe(value);
  });
  it('leaves a checkbox alone', () => {
    const el = field('<div role="dialog"><input type="checkbox" value="on"></div>');
    typeEarly(['a']);
    expect(el.value).toBe('on');
  });
  it('never types into a field of the view behind', () => {
    const el = field('<input>');
    typeEarly(['a']);
    expect(el.value).toBe('');
  });
});

it('opened from the editor, with a chunk that arrives late: the name is typed, and closing goes back to the editor', async () => {
  document.body.innerHTML = '<div class="cm-editor"><div class="cm-content" tabindex="0"></div></div><main></main>';
  const text = document.querySelector<HTMLElement>('.cm-content')!;
  text.focus();
  const behind = vi.fn();
  window.addEventListener('keydown', behind);
  const host = mount(LateDialogHost, { target: target() });
  cmp = host;
  host.open();
  flushSync();
  expect(document.activeElement).not.toBe(text); // no key reaches the note
  for (const key of 'Pesq') document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  host.arrive();
  await vi.waitFor(() => expect(target().querySelector<HTMLInputElement>('input[required]')?.value).toBe('Pesq'));
  expect(behind).not.toHaveBeenCalled();
  host.close();
  flushSync();
  expect(document.activeElement).toBe(text);
  window.removeEventListener('keydown', behind);
});
