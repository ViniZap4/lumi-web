// @vitest-environment jsdom
// Settings in English (i18n, 2026-12-04): the Idioma / Language row
// switches the whole view live, and the book settings / AI copy follow.
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';
import SettingsView from './SettingsView.svelte';
import { editorSettings } from '../lib/editor-settings.svelte.ts';
import { uiState } from '../lib/uistate.svelte.ts';
import { setLocale, setLanguage, locale } from '../lib/i18n/core.svelte.ts';
import { parseVimrc } from '../lib/vimrc.ts';
import { publishConsentText } from '../lib/publish.ts';
import { capsSummary, inviteStateText } from '../components/vault-settings/format.ts';
import { registryError, TYPE_LABEL } from '../components/vault-settings/task-statuses-form.ts';
import { POLICY_CHOICES } from '../lib/ai/policy-form.svelte.ts';
import { aiBannerText } from '../lib/ai-shell.svelte.ts';
import { CAPABILITY_CATALOGUE } from '../lib/capabilities.ts';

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
const text = () => target.textContent ?? '';

beforeEach(() => {
  editorSettings.reset();
  target = document.createElement('div');
  document.body.appendChild(target);
});
afterEach(async () => {
  if (cmp) unmount(cmp);
  cmp = null;
  target.remove();
  uiState.closeSettings();
  editorSettings.reset();
  await setLocale('pt-BR');
});

describe('Settings in English', () => {
  it('the Idioma row switches the view live', async () => {
    uiState.openSettings('general');
    cmp = mount(SettingsView, { target });
    await settle();
    expect(text()).toMatch(/Ao abrir o app/);
    expect(text()).toMatch(/Idioma/);
    const en = [...target.querySelectorAll<HTMLButtonElement>('[data-row="general.language"] button')].find((b) => b.textContent?.trim() === 'English')!;
    en.click();
    await settle();
    expect(editorSettings.value.language).toBe('en');
    // App.svelte runs this effect; the view only writes the setting.
    await setLanguage(editorSettings.value.language);
    await settle();
    expect(locale()).toBe('en');
    expect(text()).toMatch(/On launch/);
    expect(text()).toMatch(/Automatic/);
    expect(target.querySelector('[data-testid="settings-view"]')!.getAttribute('aria-label')).toBe('Settings');
    expect(document.documentElement.lang).toBe('en');
  });

  it('sections, search and the vim section render in English', async () => {
    await setLocale('en');
    uiState.openSettings('editor');
    cmp = mount(SettingsView, { target });
    await settle();
    expect(text()).toMatch(/Line numbers/);
    expect(text()).toMatch(/Appearance/);
    expect(text()).toMatch(/Accounts & servers/);
    const input = target.querySelector<HTMLInputElement>('input[type="search"]')!;
    expect(input.placeholder).toBe('Search settings');
    // Only the active language is searched (SPEC-SETTINGS §7.1).
    input.value = 'legend';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    expect(text()).toMatch(/Command legend/);
    expect(text()).not.toMatch(/Line numbers/);
    input.value = 'nothing-matches-this';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    expect(text()).toMatch(/No setting, account or book matches “nothing-matches-this”/);
  });

  it('library copy follows the language', async () => {
    await setLocale('en');
    expect(parseVimrc('frobnicate').diagnostics[0].message).toBe('unknown command `frobnicate`');
    expect(publishConsentText('all', false)).toMatch(/^The mirror server will be able to show ALL notes/);
    expect(capsSummary(['a', 'b'])).toBe('2 permissions');
    expect(inviteStateText('exhausted')).toBe('exhausted');
    expect(TYPE_LABEL.IN_PROGRESS).toBe('In progress');
    expect(registryError([])).toBe('The list needs 1 to 64 markers.');
    expect(POLICY_CHOICES[1].label).toBe('Off');
    expect(CAPABILITY_CATALOGUE[0]).toMatchObject({ id: 'note.read', label: 'Read notes', group: 'Notes' });
    expect(aiBannerText({ shared: true, effective: 'read', set_by_username: 'ana' } as never)).toBe('AI is on in this book, set by ana (read).');
    await setLocale('pt-BR');
    expect(parseVimrc('frobnicate').diagnostics[0].message).toBe('comando desconhecido `frobnicate`');
    expect(TYPE_LABEL.IN_PROGRESS).toBe('Em andamento');
  });
});
