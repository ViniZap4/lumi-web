// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';
import SettingsView from './SettingsView.svelte';
import { editorSettings } from '../lib/editor-settings.svelte.ts';
import { theme } from '../lib/theme.svelte.ts';
import { findBuiltin } from '../lib/themes/catalogue.ts';
import { uiState } from '../lib/uistate.svelte.ts';

let target: HTMLElement;
let cmp: Record<string, any> | null = null;

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await Promise.resolve();
    await tick();
    await new Promise((r) => setTimeout(r, 0));
  }
  flushSync();
}
// Time-bounded as well as round-bounded, so a slow CI runner gets 5 s.
async function waitFor<T>(fn: () => T | null | undefined | false, label: string, ms = 5000): Promise<T> {
  const deadline = Date.now() + ms;
  for (let i = 0; i < 100 || Date.now() < deadline; i++) {
    const v = fn();
    if (v) return v;
    await settle();
  }
  throw new Error(`timed out waiting for ${label}`);
}
const text = () => target.textContent ?? '';

beforeEach(() => {
  editorSettings.reset();
  target = document.createElement('div');
  document.body.appendChild(target);
});
afterEach(() => {
  if (cmp) unmount(cmp);
  cmp = null;
  target.remove();
  uiState.closeSettings();
  editorSettings.reset();
});

describe('SettingsView', () => {
  const key = (k: string, init: KeyboardEventInit = {}) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }));

  it('opens on the requested section and moves with the keyboard', async () => {
    uiState.openSettings('editor');
    cmp = mount(SettingsView, { target });
    await settle();
    expect(text()).toMatch(/Números de linha/);
    expect(text()).not.toMatch(/Ao abrir o app/);
    // ten sections of the taxonomy, in order
    const names = [...target.querySelectorAll('[data-section]')].map((b) => b.getAttribute('data-section'));
    expect(names).toEqual(['general', 'appearance', 'editor', 'keyboard', 'ai', 'sync', 'privacy', 'about', 'accounts', 'books']);
    key('j');
    await settle();
    expect(target.querySelector('[data-section="keyboard"]')!.getAttribute('aria-current')).toBe('page');
    expect(text()).toMatch(/Legenda de comandos/);
    // l enters the options, j moves, l changes (toggles) the focused switch
    key('l');
    await settle();
    expect(target.querySelector('.srow.cursor')?.getAttribute('data-row')).toBe('keyboard.profile');
  });

  it('search filters rows across sections and a switch applies instantly', async () => {
    uiState.openSettings('editor');
    cmp = mount(SettingsView, { target });
    await settle();
    key('/');
    await settle();
    expect(document.activeElement).toBe(target.querySelector('input[type="search"]'));
    const input = target.querySelector<HTMLInputElement>('input[type="search"]')!;
    input.value = 'legenda';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    expect(text()).toMatch(/Legenda de comandos/);
    expect(text()).not.toMatch(/Números de linha/);
    const toggle = target.querySelector<HTMLInputElement>('[data-row="keyboard.legend"] input.ui-switch')!;
    toggle.click();
    await settle();
    expect(editorSettings.value.legend).toBe(false);
  });

  it('u undoes, Ctrl-r redoes and R resets after an inline confirm', async () => {
    uiState.openSettings('keyboard.legend');
    cmp = mount(SettingsView, { target });
    await settle();
    expect(target.querySelector('.srow.cursor')?.getAttribute('data-row')).toBe('keyboard.legend');
    key('l');
    await settle();
    expect(editorSettings.value.legend).toBe(false);
    expect(target.querySelector('[data-row="keyboard.legend"] .dot.on')).not.toBeNull();
    key('u');
    await settle();
    expect(editorSettings.value.legend).toBe(true);
    key('r', { ctrlKey: true });
    await settle();
    expect(editorSettings.value.legend).toBe(false);
    key('R');
    await settle();
    expect(target.querySelector('[data-testid="settings-confirm"]')).not.toBeNull();
    expect(editorSettings.value.legend).toBe(false);
    key('y');
    await settle();
    expect(editorSettings.value.legend).toBe(true);
    expect(target.querySelector('[data-testid="settings-confirm"]')).toBeNull();
  });

  it('the number stepper opens with l and steps with h/l and H/L', async () => {
    uiState.openSettings('editor.tab-size');
    cmp = mount(SettingsView, { target });
    await settle();
    key('l');
    await settle();
    key('l');
    await settle();
    expect(editorSettings.value.tabSize).toBe(8);
    key('Escape');
    await settle();
    expect(target.querySelector('[data-testid="settings-view"]')).not.toBeNull();
  });

  it('the theme lists: ↓ leaves the filter for the first match, j/k walk, one Tab stop per list, Esc hands the keyboard back', async () => {
    uiState.openSettings('appearance');
    cmp = mount(SettingsView, { target });
    const filter = await waitFor(() => target.querySelector<HTMLInputElement>('[data-testid="theme-filter"]'), 'the theme lists');
    const press = (k: string) => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    const name = () => document.activeElement!.querySelector('.sw-name')?.textContent;
    expect(target.querySelectorAll('.swatch')).toHaveLength(73);
    expect(target.querySelectorAll('.swatch[tabindex="0"]')).toHaveLength(2);
    filter.value = 'nord';
    filter.dispatchEvent(new Event('input', { bubbles: true }));
    filter.focus();
    press('j');
    expect(document.activeElement).toBe(filter);
    await settle();
    const status = () => target.querySelector('.themes [role="status"]')!;
    expect(status().textContent).toBe('1 tema encontrado.');
    expect(status().closest('[role="group"]')).toBeNull();
    expect([...target.querySelectorAll('.swatches')].map((g) => [g.getAttribute('role'), g.getAttribute('aria-label')])).toEqual([['group', 'Tema escuro: Clássicos']]);
    press('ArrowDown');
    expect(name()).toBe('Nord');
    press('Escape');
    await settle();
    expect(document.activeElement!.matches('.swatch, input')).toBe(false);
    filter.value = '';
    filter.dispatchEvent(new Event('input', { bubbles: true }));
    filter.focus();
    await settle();
    press('ArrowDown');
    press('j');
    expect(name()).toBe('Lamparina');
    expect(localStorage.getItem('lumi.v2.theme')).toBeNull(); // walking is not choosing
  });

  it('the theme rows reset to "never chose", with undo; a pick equal to the default counts as one', async () => {
    const KEY = 'lumi.v2.theme';
    theme.choose('dark', findBuiltin(theme.settings.darkName)!);
    uiState.openSettingsArg('appearance.theme-dark');
    cmp = mount(SettingsView, { target });
    const row = await waitFor(() => target.querySelector('[data-row="appearance.theme-dark"].cursor'), 'the row');
    expect(row.classList.contains('nd')).toBe(true);
    key('R');
    await settle();
    key('y');
    await settle();
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({});
    expect(row.classList.contains('nd')).toBe(false);
    key('u');
    await settle();
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({ darkName: theme.settings.darkName });
    key('r', { ctrlKey: true });
    await settle();
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({});
    localStorage.removeItem(KEY);
  });

  it('a deep link opens the row; an unknown one opens the screen with a notice', async () => {
    uiState.settings = '#/settings/vim';
    cmp = mount(SettingsView, { target });
    await settle();
    expect(target.querySelector('.srow.cursor')?.getAttribute('data-row')).toBe('editor.vim');
    uiState.settings = ':settings editor.nope';
    await settle();
    expect(target.querySelector('[data-testid="settings-notice"]')!.textContent).toMatch(/desconhecida/);
  });

  it('escape-sequence presets are one click', async () => {
    uiState.openSettings('vim');
    cmp = mount(SettingsView, { target });
    await settle();
    const jj = Array.from(target.querySelectorAll('button')).find((b) => b.textContent?.trim() === '+ jj')!;
    jj.click();
    await settle();
    expect(editorSettings.value.escapeSequences).toEqual(['jj']);
  });

  it('the .vimrc is a draft until Apply; diagnostics show per line', async () => {
    uiState.openSettings('vim');
    cmp = mount(SettingsView, { target });
    const content = await waitFor(() => target.querySelector<HTMLElement>('[data-testid="vimrc-editor"] .cm-content'), 'vimrc editor');
    const { EditorView } = await import('@codemirror/view');
    const view = EditorView.findFromDOM(content)!;
    view.dispatch({ changes: { from: 0, insert: 'inoremap jj <Esc>\nfrobnicate\nset number' } });
    await settle();
    expect(editorSettings.value.vimrc).toBe('');
    expect(target.querySelector('[data-testid="vimrc-stats"]')!.textContent).toMatch(/1 mapeamento.*1 erro/s);
    expect(target.querySelector('[data-testid="vimrc-diagnostics"]')!.textContent).toMatch(/linha 2.*comando desconhecido/s);
    expect(target.querySelector('.cm-vimrc-error')?.textContent).toMatch(/comando desconhecido/);
    target.querySelector<HTMLButtonElement>('[data-testid="vimrc-apply"]')!.click();
    await settle();
    expect(editorSettings.value.vimrc).toBe('inoremap jj <Esc>\nfrobnicate\nset number');
    // `set number` now overrides the Editor toggle.
    expect(target.querySelector('[data-row="editor.line-numbers"] .badge:not(.src)')?.textContent).toBe('.vimrc');
  });
});
