// @vitest-environment jsdom
//
// English rendering of the sign-in screen, server error codes, book
// sync status and federation rows (i18n, 2026-12-04). The rest of the
// suite runs in pt-BR (src/test/setup.ts).
import { describe, it, expect, afterEach } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';
import { setLocale } from './core.svelte.ts';
import { ApiError } from '../types.ts';
import { describeError, lockedMessage } from '../auth.svelte.ts';
import { errorMessage } from '../error-message.ts';
import { stateLabel, bookStatus } from '../bookstatus.ts';
import { federationRowView } from '../federation-view.ts';
import { validateMemberKey } from '../federation.svelte.ts';
import { normalizeServerUrl } from '../serverurl.ts';
import LoginView from '../../views/LoginView.svelte';
import SyncDot from '../../components/SyncDot.svelte';
import type { Federation } from '../types.ts';

afterEach(async () => {
  await setLocale('pt-BR');
});

describe('server error codes', () => {
  it('map to pt-BR and English copy; codes stay codes', async () => {
    const e = new ApiError(401, { error: 'invalid_credentials' });
    expect(describeError(e)).toBe('Usuário ou senha inválidos.');
    await setLocale('en');
    expect(describeError(e)).toBe('Wrong username or password.');
    expect(lockedMessage(600)).toBe('Account locked — try again in 10 min');
    expect(errorMessage(new ApiError(403, { error: 'capability_missing', capability: 'vault.manage' }))).toBe('Missing permission: vault.manage');
    expect(errorMessage(new ApiError(0, { error: 'network_error', detail: 'TypeError: fetch failed' }))).toBe('Could not reach the server.');
    // Unknown codes fall back to the server's detail, then to a sentence with the code.
    expect(errorMessage(new ApiError(500, { error: 'weird_thing' }))).toBe('Something went wrong. Try again. (weird_thing)');
    expect(() => normalizeServerUrl('')).toThrow('Enter the server address.');
    expect(validateMemberKey('alice')).toBe('Member key must look like username@https://server.');
  });
});

describe('sync status', () => {
  it('labels and reasons follow the language', async () => {
    expect(stateLabel('needs_login')).toBe('Precisa entrar');
    await setLocale('en');
    expect(stateLabel('needs_login')).toBe('Sign-in needed');
    expect(stateLabel('up_to_date')).toBe('Up to date');
    const out = bookStatus(
      { kind: 'bound', vault_id: 'v', revoked: 'removed', can_edit: true } as never,
      { state: 'open' } as never,
      { state: 'idle', failures: 0, head: 0, cursor: 0 } as never,
      { state: 'SYNCED', pending: false } as never,
      { last: 'ok', nonTransientFailures: 0 } as never,
    );
    expect(out.reason).toBe('you were removed from this book');
  });

  it('SyncDot reads its label in English', async () => {
    await setLocale('en');
    const target = document.createElement('div');
    document.body.appendChild(target);
    const c = mount(SyncDot, { target, props: { state: 'syncing', pending: true, label: true } });
    flushSync();
    expect(target.querySelector('.label')?.textContent).toBe('syncing · pending');
    unmount(c);
    target.remove();
  });
});

describe('federation rows', () => {
  it('render in English', async () => {
    await setLocale('en');
    const base = { id: 'f', vault_id: 'v', role: 'home', mode: 'mirror', status: 'active', remote_url: 'https://x', last_acked_seq: 7 } as unknown as Federation;
    const v = federationRowView({ ...base, mirror_acked_seq: 90, head_seq: 100, lag_seq: 10 } as Federation);
    expect(v.role).toBe('Home');
    expect(v.mode).toBe('Read-only mirror');
    expect(v.status).toBe('active');
    expect(v.lines[0]).toBe('Mirror lag: 10 changes (confirmed 90 of 100)');
  });
});

describe('LoginView in English', () => {
  it('renders the sign-in form in English', async () => {
    await setLocale('en');
    const target = document.createElement('div');
    document.body.appendChild(target);
    const c = mount(LoginView, { target, props: {} });
    await tick();
    flushSync();
    const tabs = [...target.querySelectorAll('[role="tab"]')].map((b) => b.textContent?.trim());
    expect(tabs).toEqual(['Sign in', 'Create account']);
    expect(target.querySelector('label[for="lumi-password"]')?.textContent).toBe('Password');
    expect(target.querySelector('.remember-title')?.textContent).toBe('Remember on this device');
    expect(target.querySelector('.foot')?.textContent).toBe('Your notes stay plain markdown files on your server.');
    unmount(c);
    target.remove();
  });
});
