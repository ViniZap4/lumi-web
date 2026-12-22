// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';
import SettingsView from './SettingsView.svelte';
import { editorSettings } from '../lib/editor-settings.svelte.ts';
import { theme } from '../lib/theme.svelte.ts';
import { findBuiltin } from '../lib/themes/catalogue.ts';
import { ownThemes } from '../lib/themes/own.svelte.ts';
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

  it('undo after a reset never replaces a newer theme pick', async () => {
    const KEY = 'lumi.v2.theme';
    const picked = () => JSON.parse(localStorage.getItem(KEY)!).darkName;
    theme.choose('dark', findBuiltin('nord')!);
    uiState.openSettingsArg('appearance.theme-dark');
    cmp = mount(SettingsView, { target });
    await waitFor(() => target.querySelector('[data-row="appearance.theme-dark"].cursor'), 'the row');
    const reset = async () => {
      key('R');
      await settle();
      key('y');
      await settle();
      expect(picked()).toBeUndefined();
    };
    await reset();
    // Picked in the list: one more step, undone first.
    const swatch = [...target.querySelectorAll<HTMLElement>('.swatch')].find((b) => b.textContent!.includes('Dracula'))!;
    swatch.click();
    await settle();
    expect(picked()).toBe('dracula');
    key('u');
    await settle();
    expect(picked()).toBeUndefined();
    key('u');
    await settle();
    expect(picked()).toBe('nord');
    // Picked somewhere else: the undo of the reset is dropped.
    await reset();
    theme.choose('dark', findBuiltin('dracula')!);
    key('u');
    await settle();
    expect(picked()).toBe('dracula');
    localStorage.removeItem(KEY);
  });

  it('undo and redo of a section leave out only what changed somewhere else since', async () => {
    const KEY = 'lumi.v2.theme';
    const now = () => JSON.parse(localStorage.getItem(KEY)!);
    theme.choose('dark', findBuiltin('nord')!);
    theme.choose('light', findBuiltin('gruvbox-light')!);
    uiState.openSettingsArg('appearance.theme-dark');
    cmp = mount(SettingsView, { target });
    await waitFor(() => target.querySelector('[data-row="appearance.theme-dark"].cursor'), 'the row');
    key('h'); // the list of sections: R is the whole section
    key('R');
    await settle();
    key('y');
    await settle();
    expect(now()).toEqual({});
    theme.choose('dark', findBuiltin('dracula')!); // in the picker, or another tab
    key('u');
    await settle();
    expect(now()).toMatchObject({ darkName: 'dracula', lightName: 'gruvbox-light' });
    theme.choose('light', findBuiltin('github-light')!);
    theme.choose('dark', findBuiltin('nord')!);
    key('r', { ctrlKey: true });
    await settle();
    expect(now()).toMatchObject({ darkName: 'nord', lightName: 'github-light' });
    // Both undone, one picked again: the redo resets the other alone.
    key('R');
    await settle();
    key('y');
    await settle();
    key('u');
    await settle();
    expect(now()).toEqual({ darkName: 'nord', lightName: 'github-light' });
    theme.choose('dark', findBuiltin('dracula')!);
    key('r', { ctrlKey: true });
    await settle();
    expect(now()).toEqual({ darkName: 'dracula' });
    localStorage.removeItem(KEY);
  });

  describe('themes by file', () => {
    const FILE = 'lumi.v2.theme-file.';
    const serra = 'lumi-theme: 1\nid: serra\nname: Serra\ncolors:\n  background: "#101820"\n  text: "#f0f0f0"\n  primary: "#ff7a6b"\n';
    // jsdom's File has no arrayBuffer.
    const file = (name: string, text: string) => Object.assign(new File([text], name), { arrayBuffer: async () => new TextEncoder().encode(text).buffer });
    const open = async () => {
      uiState.openSettingsArg('appearance.theme-dark');
      cmp = mount(SettingsView, { target });
      await waitFor(() => target.querySelector('[data-testid="own-themes"]'), 'the block');
      await settle();
    };
    const drop = async (...files: File[]) => {
      const e = Object.assign(new Event('drop', { bubbles: true, cancelable: true }), { dataTransfer: { types: ['Files'], files } });
      target.querySelector('.theme-files')!.dispatchEvent(e);
      expect(e.defaultPrevented).toBe(true);
      await waitFor(() => target.querySelectorAll('[data-testid="theme-pending"]').length >= files.length || null, 'the files');
      await settle();
    };
    const focused = () => document.activeElement?.textContent;
    const press = (k: string) => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    const status = () => target.querySelector('.own-notice [role="status"]')!.textContent;
    afterEach(() => {
      for (const t of [...ownThemes.list]) ownThemes.remove(t.id);
      localStorage.clear();
    });

    it('a dropped file is shown first, kept on an answer, and never applied by itself; the focus follows', async () => {
      await open();
      await drop(file('serra.yaml', serra), file('bad.yaml', serra.replace('"#f0f0f0"', 'red;} body{')));
      expect(localStorage.getItem(FILE + 'serra')).toBeNull();
      expect(focused()).toBe('Adicionar');
      expect(target.querySelector('[role="alert"]')!.textContent).toMatch(/bad\.yaml.*Linha 6: "red;} body{" não é uma cor para text/);
      (document.activeElement as HTMLElement).click();
      await settle();
      expect(localStorage.getItem(FILE + 'serra')).not.toBeNull();
      expect(localStorage.getItem('lumi.v2.theme')).toBeNull();
      expect(status()).toContain('Serra foi adicionado');
      expect(focused()).toBe('Dispensar');
      (document.activeElement as HTMLElement).click();
      await settle();
      expect(focused()).toBe('Adicionar tema…');
      expect(target.querySelector('.swatches .sw-name')!.textContent).toBe('Serra');
      // The same id again: a new name, or theirs replaced when they say so.
      await drop(file('serra.yaml', serra));
      expect(target.querySelector('[data-testid="theme-pending"]')!.textContent).toContain('vai ser salvo como serra-2');
      expect([...target.querySelectorAll('.pending button')].map((b) => b.textContent)).toEqual(['Adicionar', 'Substituir o seu', 'Descartar']);
    });

    it('without room a replacement is refused, said, and stays to be answered', async () => {
      ownThemes.put('serra', serra);
      await open();
      await drop(file('serra.yaml', serra.replace('#101820', '#201018')));
      const full = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
        throw new DOMException('full', 'QuotaExceededError');
      });
      [...target.querySelectorAll<HTMLElement>('.pending button')].find((b) => b.textContent === 'Substituir o seu')!.click();
      full.mockRestore();
      await settle();
      expect(status()).toMatch(/^Serra não foi substituído/);
      expect(target.querySelectorAll('[data-testid="theme-pending"]')).toHaveLength(1);
      expect(localStorage.getItem(FILE + 'serra')).toContain('#101820');
    });

    it('an answer given while another file is read is kept', async () => {
      await open();
      await drop(file('a.yaml', serra));
      let arrive = (): void => {};
      const slow = Object.assign(new File(['x'], 'b.yaml'), { arrayBuffer: () => new Promise((r) => (arrive = () => r(new TextEncoder().encode(serra.replace('Serra', 'Vale')).buffer))) });
      const e = Object.assign(new Event('drop', { bubbles: true, cancelable: true }), { dataTransfer: { types: ['Files'], files: [slow] } });
      target.querySelector('.theme-files')!.dispatchEvent(e);
      await settle();
      [...target.querySelectorAll<HTMLElement>('.pending button')].find((b) => b.textContent === 'Descartar')!.click();
      await settle();
      arrive();
      await waitFor(() => target.querySelector('[data-testid="theme-pending"]'), 'the second file');
      expect([...target.querySelectorAll('.pending .own-name')].map((x) => x.textContent)).toEqual(['Vale']);
    });

    it('many problems: the first 20 and how many more; two themes of one name are told apart in the labels', async () => {
      await open();
      await drop(file('bad.yaml', serra + Array.from({ length: 50 }, (_, i) => `  text${i}\n`).join('')));
      const lines = target.querySelectorAll('[role="alert"] li');
      expect(lines).toHaveLength(21);
      expect(lines[20].textContent).toBe('e mais 30');
      ownThemes.put('serra', serra);
      ownThemes.put('outra', serra);
      await settle();
      expect([...target.querySelectorAll('.own-act')].map((b) => b.getAttribute('aria-label'))).toEqual(['Exportar Serra (outra)', 'Remover Serra (outra)', 'Exportar Serra (serra)', 'Remover Serra (serra)']);
    });

    it('j/k walk the list, one Tab stop; a removal can be undone from where the focus is', async () => {
      ownThemes.put('serra', serra);
      ownThemes.put('vale', serra.replace('Serra', 'Vale'));
      await open();
      const acts = [...target.querySelectorAll<HTMLElement>('.own-act')];
      expect(acts.map((b) => b.getAttribute('aria-label'))).toEqual(['Exportar Serra', 'Remover Serra', 'Exportar Vale', 'Remover Vale']);
      expect(acts.map((b) => b.tabIndex)).toEqual([0, -1, -1, -1]);
      acts[0].focus();
      press('j');
      await settle();
      expect(document.activeElement).toBe(acts[1]);
      expect(acts.map((b) => b.tabIndex)).toEqual([-1, 0, -1, -1]);
      press('Enter');
      await settle();
      expect(localStorage.getItem(FILE + 'serra')).toBeNull();
      expect(focused()).toBe('Desfazer');
      (document.activeElement as HTMLElement).click();
      await settle();
      expect(localStorage.getItem(FILE + 'serra')).not.toBeNull();
      expect(document.activeElement!.getAttribute('aria-label')).toBe('Remover Serra');
      press('Escape');
      await settle();
      expect(target.querySelector('.own-list')!.contains(document.activeElement)).toBe(false);
    });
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
