// @vitest-environment jsdom
//
// Book settings → Pessoas (SPEC-LIVROS-SERVIDORES §4): role chip and
// since-when per member, remove needs an inline confirm (no request
// before it), controls are read-only without members.manage.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import PeopleTab from './PeopleTab.svelte';
import { vaultMembers } from '../../lib/vaultmembers.svelte.ts';
import { auth } from '../../lib/auth.svelte.ts';
import { VaultSettingsController } from './settings.svelte.ts';

let target: HTMLElement;
let cmp: Record<string, any> | null = null;
const remove = vi.fn(async () => {});

const member = (id: string, name: string) => ({
  vault_id: 'v', user_id: id, role_id: 'r1', username: name, display_name: name, role_name: 'Editor', capabilities: [], joined_at: '2026-01-02T00:00:00Z',
});

function render(canManage: boolean) {
  const s = new VaultSettingsController();
  Object.defineProperty(s, 'canManageMembers', { value: canManage });
  Object.defineProperty(s, 'canInvite', { value: false });
  cmp = mount(PeopleTab, { target, props: { s } });
  flushSync();
  return s;
}

beforeEach(() => {
  vaultMembers.members = [member('u1', 'ana'), member('u2', 'bia')] as any;
  vaultMembers.roles = [{ id: 'r1', name: 'Editor' }] as any;
  vaultMembers.invites = [];
  (auth as any).user = { id: 'u1' };
  (vaultMembers as any).removeMember = remove;
  remove.mockClear();
  target = document.createElement('div');
  document.body.appendChild(target);
});
afterEach(() => {
  if (cmp) unmount(cmp);
  cmp = null;
  target.remove();
});

describe('PeopleTab', () => {
  it('shows the role once and the joined date per member', () => {
    render(true);
    const rows = target.querySelectorAll('[data-testid=person-row]');
    expect(rows.length).toBe(2);
    expect(rows[1].querySelector('select')!.selectedOptions[0]!.textContent).toBe('Editor');
    expect(rows[1].querySelector('[data-testid=role-chip]')).toBeNull();
    expect(rows[1].textContent).toMatch(/@bia/);
  });

  it('remove asks inline first and sends nothing until confirmed', async () => {
    const s = render(true);
    const btn = [...target.querySelectorAll('button.danger')].find((b) => b.textContent === 'Remover') as HTMLElement;
    btn.click();
    flushSync();
    expect(remove).not.toHaveBeenCalled();
    expect(target.querySelector('[role=alert]')).toBeTruthy();
    // The question replaces the row's controls and the way out has the focus.
    const row = target.querySelectorAll('[data-testid=person-row]')[1]!;
    expect(row.querySelector('select')).toBeNull();
    expect(row.querySelector('[role=alert]')!.textContent).toContain('bia');
    expect(document.activeElement!.textContent).toBe('Cancelar');
    (target.querySelector('[data-testid=remove-yes]') as HTMLElement).click();
    await new Promise((r) => setTimeout(r, 0));
    flushSync();
    expect(remove).toHaveBeenCalledWith('u2');
    expect(s.pendingRemove).toBeNull();
  });

  it('is read-only without members.manage', () => {
    render(false);
    expect(target.querySelector('select')).toBeNull();
    const rows = target.querySelectorAll('[data-testid=person-row]');
    expect(rows[1].textContent!.match(/Editor/g)).toHaveLength(1);
    expect(rows[1].querySelector('[data-testid=role-chip]')?.textContent).toBe('Editor');
    expect([...target.querySelectorAll('button')].some((b) => b.textContent === 'Remover')).toBe(false);
  });
});
