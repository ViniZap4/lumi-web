// @vitest-environment jsdom
//
// The settings screen for who doesn't use the vim keys: Tab is the
// browser's own, a control reached with it answers Enter, `?` opens over the
// screen, and every value has a word.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import SettingsView from './SettingsView.svelte';
import { uiState } from '../lib/uistate.svelte.ts';
import { editorSettings } from '../lib/editor-settings.svelte.ts';
import { WEB_ROWS, valueLabel } from '../lib/settings/screen-model.ts';
import pt from '../lib/i18n/catalog/settings.ts';
import * as en from '../lib/i18n/catalog/settings.en.ts';

async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) {
    flushSync();
    await tick();
    await new Promise((r) => setTimeout(r, 0));
  }
}
const q = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel);
async function key(k: string, init: KeyboardEventInit = {}): Promise<KeyboardEvent> {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });
  (document.activeElement ?? document.body).dispatchEvent(e);
  await settle();
  return e;
}

describe('settings without vim keys', () => {
  let target: HTMLElement;
  let cmp: Record<string, unknown>;
  beforeEach(async () => {
    target = document.createElement('div');
    document.body.appendChild(target);
    uiState.openSettings('keyboard.legend');
    cmp = mount(SettingsView, { target });
    await settle();
  });
  afterEach(() => {
    void unmount(cmp);
    uiState.closeSettings();
    editorSettings.update({ legend: true });
    target.remove();
  });

  it('Tab and Shift+Tab are never taken', async () => {
    expect((await key('Tab')).defaultPrevented).toBe(false);
    expect((await key('Tab', { shiftKey: true })).defaultPrevented).toBe(false);
  });

  it('a control reached with Tab takes the cursor and answers Enter itself', async () => {
    const other = [...document.querySelectorAll<HTMLElement>('.srow')].find((r) => !r.classList.contains('cursor'))!;
    other.querySelector<HTMLElement>('button, input')!.focus();
    await settle();
    expect(q('.srow.cursor')).toBe(other);
    expect(q('[data-testid="settings-list"]')!.getAttribute('aria-activedescendant')).toBe(other.id);
    expect((await key('Enter')).defaultPrevented).toBe(false);
  });

  it('asked to reset: Tab reaches the answers, and Enter on "Cancelar" does not reset', async () => {
    await key('l');
    expect(editorSettings.value.legend).toBe(false);
    await key('R');
    // The question holds Tab, as the one about edits not saved does.
    expect((await key('Tab')).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(q('[data-testid="settings-confirm"] button'));
    q('[data-testid="settings-confirm"] button.ghost')!.focus();
    expect((await key('Tab')).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(q('[data-testid="settings-confirm"] button'));
    q('[data-testid="settings-confirm"] button.ghost')!.focus();
    expect((await key('Enter')).defaultPrevented).toBe(false);
    expect(editorSettings.value.legend).toBe(false);
    q('[data-testid="settings-confirm"] button.ghost')!.click();
    await settle();
    expect(q('[data-testid="settings-confirm"]')).toBeNull();
    expect(document.activeElement).toBe(q('[data-testid="settings-list"]'));
  });

  it('asked to reset: Enter on another control does not reset; Enter where it was asked does', async () => {
    await key('l');
    await key('R');
    q('[data-testid="settings-back"]')!.focus();
    await key('Enter');
    expect(editorSettings.value.legend).toBe(false);
    expect(q('[data-testid="settings-confirm"]')).not.toBeNull();
    q('[data-testid="settings-list"]')!.focus();
    await key('Enter');
    expect(editorSettings.value.legend).toBe(true);
  });

  it('Enter and Space belong to the focused link or button, wherever it is; j gives them back to the cursor', async () => {
    const back = q<HTMLElement>('[data-testid="settings-back"]')!;
    back.focus();
    expect((await key('Enter')).defaultPrevented).toBe(false);
    q<HTMLElement>('[data-section="about"]')!.click();
    await settle();
    const credits = q<HTMLElement>('a[href="/theme-credits.txt"]')!;
    credits.focus();
    expect((await key('Enter')).defaultPrevented).toBe(false);
    q<HTMLElement>('[data-section="keyboard"]')!.click();
    await settle();
    const rows = [...document.querySelectorAll<HTMLElement>('.srow')];
    rows[0]!.querySelector<HTMLElement>('button, input')!.focus();
    await key('j');
    expect(document.activeElement).toBe(q('[data-testid="settings-list"]'));
    expect(q('.srow.cursor')).toBe(rows[1]);
  });

  it('↺ asks, and Enter right after it is "yes"', async () => {
    await key('l');
    expect(editorSettings.value.legend).toBe(false);
    q('.srow.cursor .reset')!.focus();
    q('.srow.cursor .reset')!.click();
    await settle();
    expect(q('[data-testid="settings-confirm"]')).not.toBeNull();
    await key('Enter');
    expect(editorSettings.value.legend).toBe(true);
  });

  it('j takes the focus back from a control outside the list too', async () => {
    q('[data-testid="settings-to-list"]')!.focus();
    await key('k');
    expect(document.activeElement).toBe(q('[data-testid="settings-list"]'));
  });

  it('an open stepper closes when another row takes the focus, and holds no Enter outside its row', async () => {
    q('[data-section="editor"]')!.click();
    await settle();
    const number = q<HTMLElement>('.srow[data-kind="number"]')!;
    const open = async () => {
      number.querySelector<HTMLElement>('button:not(:disabled)')!.focus();
      q('[data-testid="settings-list"]')!.focus();
      await key('Enter');
      expect(number.querySelector('.stepper.open')).not.toBeNull();
    };
    await open();
    q('[data-testid="settings-back"]')!.focus();
    expect((await key('Enter')).defaultPrevented).toBe(false);
    [...document.querySelectorAll<HTMLElement>('.srow')].find((r) => r !== number && r.querySelector('button, input'))!.querySelector<HTMLElement>('button, input')!.focus();
    await settle();
    expect(q('.stepper.open')).toBeNull();
  });

  it('a result that is a place takes the cursor with the focus, and answers Enter itself', async () => {
    const box = q<HTMLInputElement>('.search input')!;
    box.focus();
    box.value = 'conta';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    for (let i = 0; i < 80 && !q('[data-place]'); i++) await settle();
    const place = [...document.querySelectorAll<HTMLElement>('[data-place]')].at(-1)!;
    place.focus();
    await settle();
    expect(place.classList.contains('cursor')).toBe(true);
    expect((await key('Enter')).defaultPrevented).toBe(false);
  });

  it('`?` opens over the settings, on their keys, and Esc returns to the same row', { timeout: 20_000 }, async () => {
    await key('?');
    // Its chunk is slow while the whole suite runs.
    await vi.waitFor(() => expect(q('[data-testid="help"]')).not.toBeNull(), 10_000);
    await settle();
    expect(q('[data-testid="help"] h3')!.textContent).toBe(q('[data-testid="help"] section h3')!.textContent);
    expect(uiState.settings).toBeTruthy();
    await key('j');
    expect(q('.srow.cursor')!.dataset.row).toBe('keyboard.legend');
    await key('Escape');
    expect(q('[data-testid="help"]')).toBeNull();
    expect(q('[data-testid="settings-view"]')).not.toBeNull();
    expect(q('.srow.cursor')!.dataset.row).toBe('keyboard.legend');
  });
});

describe('every value has a word', () => {
  // The same in both languages: names, not program words.
  const NAMES = new Set(['English', 'Markdown', 'Wiki', 'Vim']);
  const labels = (values: Record<string, string>, id: string, v: string) => values[`${id.slice(id.lastIndexOf('.') + 1)}=${v}`] ?? values[v];
  const rows = WEB_ROWS.filter((r) => r.row.type === 'enum');

  it('a registry value without a label fails here', () => {
    expect(rows.length).toBeGreaterThan(10);
    const bare: string[] = [];
    for (const r of rows) for (const v of r.row.values as string[]) {
      for (const cat of [pt.screen.values, en.default.screen.values] as unknown as Record<string, string>[]) {
        const l = labels(cat, r.id, v);
        if (!l || (l === v && !NAMES.has(l))) bare.push(`${r.id}=${v}`);
      }
    }
    expect(bare).toEqual([]);
  });
  it('the units of the reading focus are three words of one kind', () => {
    const r = rows.find((x) => x.id === 'appearance.reading.focus-unit')!;
    expect((r.row.values as string[]).map((v) => valueLabel(r, v))).toEqual(['Frase', 'Parágrafo', 'Linha']);
  });
});
