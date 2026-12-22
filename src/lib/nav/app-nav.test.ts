// @vitest-environment jsdom
// The app-level history (Início, books, settings): which entry the
// window's state maps to, and how the entries stack (SPEC-NAVEGACAO §1).
import { describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { accounts, type Account } from '../accounts.svelte.ts';
import { books } from '../books.svelte.ts';
import { uiState } from '../uistate.svelte.ts';
import { AppNav, appEntryFor } from './app-nav.svelte.ts';
import { NavHistory } from './history.ts';

const base = { authenticated: true, pickerOpen: false, homeOpen: false, activeBook: { id: 'b1', name: 'Pessoal' }, settings: null as string | null };

describe('appEntryFor', () => {
  it('maps the window state to one entry', () => {
    expect(appEntryFor({ ...base, authenticated: false })).toBeNull();
    expect(appEntryFor({ ...base })?.key).toBe('book:b1');
    expect(appEntryFor({ ...base, homeOpen: true })?.key).toBe('home');
    expect(appEntryFor({ ...base, pickerOpen: true })?.key).toBe('books');
    expect(appEntryFor({ ...base, activeBook: null })?.key).toBe('home');
    expect(appEntryFor({ ...base, settings: 'general' })).toMatchObject({ key: 'settings', data: { kind: 'settings', ref: 'general' } });
  });
  it('settings win over the screen behind them', () => {
    expect(appEntryFor({ ...base, homeOpen: true, settings: ':settings ia' })?.key).toBe('settings');
  });
});

describe('app history', () => {
  it('Início → settings → back → forward', () => {
    const h = new NavHistory<{ kind: string }>();
    const e = (key: string) => ({ key, title: key, data: { kind: key } });
    h.push(e('home'));
    h.push(e('settings'));
    h.push(e('settings')); // a section change replaces, never stacks
    expect(h.length).toBe(2);
    expect(h.back().moved).toBe(true);
    expect(h.current?.key).toBe('home');
    expect(h.back()).toMatchObject({ moved: false, edge: 'start' });
    expect(h.forward().moved).toBe(true);
    expect(h.current?.key).toBe('settings');
  });
});

describe('the installed controller', () => {
  it('records each screen once, and drops it all on sign-out', () => {
    accounts.list = [{ key: 'https://a.example#ana', server_url: 'https://a.example', username: 'ana', status: 'ok' } as Account];
    books.homeOpen = true;
    const nav = new AppNav();
    nav.install();
    try {
      flushSync(); // an effect that reads what it writes throws here
      expect(nav.hist.current?.key).toBe('home');
      expect(nav.version).toBe(1);
      uiState.openSettings('general');
      flushSync();
      expect(nav.hist.current?.key).toBe('settings');
      expect(nav.move(-1)).toBe(true); // nothing to ask about
      flushSync();
      expect(uiState.settings).toBeNull();
      expect(books.homeOpen).toBe(true);
      accounts.list = [];
      flushSync();
      expect(nav.hist.length).toBe(0);
    } finally {
      nav.destroy();
      uiState.closeSettings();
      books.clear();
    }
  });
});
