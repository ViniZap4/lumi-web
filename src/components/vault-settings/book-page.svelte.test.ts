// @vitest-environment jsdom
//
// The book's settings page when things go wrong or don't fit: the people
// failed to load, a person's row, a role in words, a past invite.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import BookSettingsPage from './BookSettingsPage.svelte';
import RolesTab from './RolesTab.svelte';
import { VaultSettingsController } from './settings.svelte.ts';
import { vaultMembers } from '../../lib/vaultmembers.svelte.ts';
import { vaults } from '../../lib/vaults.svelte.ts';

let target: HTMLElement;
let undo: (() => void)[] = [];
const one = <T extends HTMLElement>(sel: string) => target.querySelector<T>(sel);
const show = (view: any, props: Record<string, unknown>): void => {
  const c = mount(view, { target, props });
  undo.push(() => void unmount(c));
  flushSync();
};

beforeEach(() => {
  target = document.createElement('div');
  document.body.appendChild(target);
});
afterEach(() => {
  for (const f of undo.reverse()) f();
  undo = [];
  vaultMembers.roles = [];
  vaultMembers.lastError = null;
  vi.restoreAllMocks();
  target.remove();
});

it('people that did not load: a sentence and a way out, the server word only in the title', async () => {
  vi.spyOn(vaults, 'selectedID', 'get').mockReturnValue('v1');
  const open = vi.spyOn(vaultMembers, 'openVault').mockImplementation(async () => {
    vaultMembers.lastError = 'not_found';
  });
  show(BookSettingsPage, {});
  await tick();
  flushSync();
  const box = one('[data-testid="people-failed"]')!;
  expect(box.textContent).toContain('Não deu para carregar as pessoas deste livro.');
  expect(box.textContent).not.toContain('not_found');
  expect(box.querySelector('span')!.title).toBe('not_found');
  open.mockClear();
  box.querySelector('button')!.click();
  expect(open).toHaveBeenCalledWith('v1');
});

describe('roles', () => {
  it('say what they allow; more than one permission opens to its list', () => {
    vaultMembers.roles = [
      { id: 'a', name: 'Leitor', capabilities: ['note.read'], is_seed: true },
      { id: 'b', name: 'Revisor', capabilities: ['note.read', 'note.edit'], is_seed: true },
    ] as any;
    show(RolesTab, { s: new VaultSettingsController() });
    const rows = [...target.querySelectorAll('li.row')];
    expect(rows[0]!.querySelector('.meta')!.textContent).toBe('Ler notas');
    expect(rows[1]!.querySelector('summary')!.textContent).toBe('2 permissões');
    expect(rows[1]!.querySelector('details')!.textContent).toContain('Ler notas · Editar notas');
  });

  it('the editor opened from its button has the keyboard', async () => {
    const s = new VaultSettingsController();
    Object.defineProperty(s, 'canManageRoles', { value: true });
    show(RolesTab, { s });
    const btn = one<HTMLButtonElement>('.invite-bar button')!;
    btn.focus();
    btn.click();
    flushSync();
    await tick();
    expect(document.activeElement).toBe(one('.create-form input[type="text"]'));
  });
});
