// Início, the explorer's file plans and the books level in English
// (i18n, 2026-12-04): the pure surfaces switch with the locale.
import { describe, it, expect, afterEach } from 'vitest';
import { setLocale } from '../i18n/core.svelte.ts';
import { greeting, longDate } from './today.ts';
import { homeMenu } from './home-menu.ts';
import { planCreate, planFolderRename, pathError, copyTitle } from '../fileops.ts';
import { switcherModel, groupLabel } from '../book-switcher.ts';

afterEach(async () => {
  await setLocale('pt-BR');
});

const wed = new Date(2026, 11, 2, 9, 30);

describe('Início header', () => {
  it('pt-BR', () => {
    expect(greeting(wed)).toBe('Bom dia');
    expect(longDate(wed)).toBe('quarta-feira, 2 de dezembro de 2026');
  });
  it('English', async () => {
    await setLocale('en');
    expect(greeting(wed)).toBe('Good morning');
    expect(greeting(new Date(2026, 11, 2, 15))).toBe('Good afternoon');
    expect(greeting(new Date(2026, 11, 2, 22))).toBe('Good evening');
    expect(longDate(wed)).toBe('Wednesday, December 2, 2026');
  });
});

describe('Início item menu', () => {
  it('English labels, same ids and keys', async () => {
    await setLocale('en');
    const m = homeMenu('hoje', { item: { kind: 'task', title: 'x', date: '2026-12-01', addr: { line: 1 }, done: false } as never, today: '2026-12-02' });
    expect(m.map((e) => e.label)).toEqual(['Open', 'Open beside', 'Complete', 'Change status…', 'Reschedule for today', 'Reschedule for tomorrow', 'Reschedule for next week', 'Turn into a note']);
    expect(m.map((e) => e.keys)).toEqual(['⏎', 'o', 'x', 's', 'h', 'a', 'w', 't']);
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

describe('book switcher model', () => {
  it('local books and action rows in English', async () => {
    await setLocale('en');
    expect(groupLabel({ server_url: '', account: '' })).toBe('This device');
    const rows = switcherModel([], '').rows;
    expect(rows.map((r) => (r.kind === 'action' ? r.label : ''))).toEqual(['New book', 'Link a book from a server', 'Accounts and servers']);
  });
});
