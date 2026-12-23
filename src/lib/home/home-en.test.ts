// Início, the explorer's file plans and the books level in English
// (i18n, 2026-12-04): the pure surfaces switch with the locale.
import { describe, it, expect, afterEach } from 'vitest';
import { setLocale } from '../i18n/core.svelte.ts';
import { homeMenu } from './home-menu.ts';
import { planCreate, planFolderRename, pathError } from '../fileops-plan.ts';
import { copyTitle } from '../fileops.ts';
import { accountLabel } from './home-groups.ts';
import tb from '../i18n/catalog/books.ts';
import th from '../i18n/catalog/home.ts';

afterEach(async () => {
  await setLocale('pt-BR');
});

describe('Início row menu', () => {
  it('English labels, same ids and keys', async () => {
    await setLocale('en');
    expect(homeMenu('recentes').map((e) => e.label)).toEqual(['Open', 'Open beside']);
    expect(homeMenu('books').map((e) => e.label)).toEqual(['Open the book']);
    expect(homeMenu('recentes').map((e) => e.keys)).toEqual(['⏎', 'o']);
  });
});

describe('explorer file plans', () => {
  it('pt-BR messages', () => {
    expect(planCreate('', '  ')).toEqual({ kind: 'error', message: 'digite um nome (termine com / para uma pasta)' });
    expect(pathError('.x')).toBe('“.x”: nomes não podem começar com ponto');
    expect(copyTitle('A', new Set())).toBe('A cópia');
  });
  it('English messages', async () => {
    await setLocale('en');
    expect(planCreate('', '  ')).toEqual({ kind: 'error', message: 'type a name (end with / for a folder)' });
    expect(planFolderRename('a', 'a/b')).toEqual({ kind: 'error', message: 'a folder cannot move inside itself' });
    expect(copyTitle('A', new Set(['A copy']))).toBe('A copy 2');
  });
});

describe('Início book actions and groups (LUMI-144, LUMI-165)', () => {
  it('local books, actions and access words in English', async () => {
    await setLocale('en');
    expect(accountLabel({ id: 'x', name: 'x', server_url: '', account: '' }, { thisDevice: tb.thisDevice, personal: th.groups.personal, org: th.groups.org, server: (u) => u })).toBe('This device');
    expect([th.actions.newBook, th.actions.link, th.actions.accounts]).toEqual(['New book', 'Link a book from a server', 'Accounts and servers']);
    expect([tb.access.read, tb.access.seal]).toEqual(['read', 'Read-only']);
  });
});
