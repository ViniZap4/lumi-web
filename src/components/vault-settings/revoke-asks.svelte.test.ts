// @vitest-environment jsdom
//
// C-98: an active invite, a federation invite and a calendar address ask in
// their row before they are revoked. The requests that left are counted.

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { accounts } from '../../lib/accounts.svelte.ts';
import { setClientResolver } from '../../lib/api.ts';
import { books } from '../../lib/books.svelte.ts';
import { federation } from '../../lib/federation.svelte.ts';
import { vaultMembers } from '../../lib/vaultmembers.svelte.ts';
import { vaults } from '../../lib/vaults.svelte.ts';
import CalendarTab from './CalendarTab.svelte';
import FederationTab from './FederationTab.svelte';
import InvitesTab from './InvitesTab.svelte';
import { VaultSettingsController } from './settings.svelte.ts';

const S = 'https://lumi.work.com';
const soon = new Date(Date.now() + 86_400_000).toISOString();
let target: HTMLElement;
let cmp: Record<string, unknown> | null = null;
let sent: string[];
let hold: Promise<void> | null;
let refuse: boolean;
let s: VaultSettingsController;

async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) {
    await tick();
    await new Promise((r) => setTimeout(r, 0));
  }
  flushSync();
}
const deletes = () => sent.filter((x) => x.startsWith('DELETE'));
const at = () => document.activeElement as HTMLElement;

beforeEach(async () => {
  sent = [];
  hold = null;
  refuse = false;
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const path = String(url).replace(S, '');
    sent.push(`${init.method ?? 'GET'} ${path}`);
    if (init.method === 'DELETE') {
      await hold;
      return refuse ? new Response('{"error":"forbidden"}', { status: 403, headers: { 'content-type': 'application/json' } }) : new Response(null, { status: 204 });
    }
    const body = path.includes('calendars') ? { calendars: ['c0', 'c1'].map((id) => ({ id, name: 'Agenda ' + id, prefix: 'lpc_' + id, books: [], created_at: soon })) } : { timezone: 'UTC', daily: {} };
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  });
  await accounts.add({ server_url: S, username: 'ana', user_id: 'u1', display_name: 'Ana', added_at: soon, expires_at: null, remember: false }, 'tk');
  books.addCreated({ id: 'v1', name: 'Livro', slug: 'livro', created_by: 'u1', created_at: '', owner_user_id: 'u1' }, S + '#ana');
  books.setActive('v1');
  const client = () => books.clientForVault('v1');
  setClientResolver({ forVault: client, forAccount: client, active: client });
  vi.spyOn(vaults, 'selectedID', 'get').mockReturnValue('v1');
  (vaultMembers as any).vaultID = 'v1';
  (federation as any).vaultID = 'v1';
  vaultMembers.invites = ['i0', 'i1'].map((token) => ({ token, role_id: 'r', max_uses: 1, use_count: 0, expires_at: soon, created_at: soon })) as never;
  federation.invites = ['f0', 'f1'].map((token) => ({ token, created_at: soon, expires_at: soon })) as never;
  s = new VaultSettingsController();
  for (const c of ['canInvite', 'canFederate']) Object.defineProperty(s, c, { value: true });
  target = document.body.appendChild(document.createElement('div'));
});
afterEach(async () => {
  if (cmp) void unmount(cmp);
  cmp = null;
  target.remove();
  vaultMembers.invites = [];
  federation.invites = [];
  books.clear();
  for (const a of [...accounts.list]) await accounts.forget(a.key);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const cases = [
  ['invite', InvitesTab, 'invite-row', /invites\/i0$/, 'Revogar este convite? Quem o recebeu não consegue mais usá-lo.'],
  ['federation invite', FederationTab, 'fed-invite-row', /f0$/, 'Revogar este convite? Quem o recebeu não consegue mais usá-lo.'],
  ['calendar address', CalendarTab, 'calendar-row', /calendars\/c0$/, 'Revogar este endereço? Os calendários que o assinam param de atualizar.'],
] as const;

it.each(cases)('%s: asks first with the focus on "Cancelar"; then one DELETE, however often it is pressed', async (_n, Tab, row, path, text) => {
  cmp = mount(Tab as never, { target, props: { s } as never });
  await settle();
  const first = () => target.querySelectorAll<HTMLElement>(`[data-testid="${row}"]`)[0]!;
  const revoke = () => [...first().querySelectorAll('button')].find((b) => b.textContent!.trim() === 'Revogar');
  expect(revoke()).toBeDefined();
  revoke()!.click();
  await settle();
  expect(first().querySelector('[role="alert"]')!.textContent).toBe(text);
  expect(at().textContent).toBe('Cancelar');
  expect(deletes()).toEqual([]);
  // "Cancelar" sends nothing and the button is back.
  at().click();
  await settle();
  expect(deletes()).toEqual([]);
  revoke()!.click();
  await settle();
  let go = () => {};
  hold = new Promise((r) => (go = r));
  const yes = first().querySelector<HTMLButtonElement>('[data-testid="row-yes"]')!;
  expect(yes.textContent).toBe('Sim, revogar');
  yes.click();
  yes.click();
  await settle();
  yes.click();
  go();
  await settle();
  expect(deletes()).toHaveLength(1);
  expect(deletes()[0]).toMatch(path);
  expect(target.querySelector('[data-testid="row-question"]')).toBeNull();
});

it.each(cases)('%s refused by the server: said, the row can be asked again', async (_n, Tab, row) => {
  refuse = true;
  cmp = mount(Tab as never, { target, props: { s } as never });
  await settle();
  const press = (text: string) => [...target.querySelectorAll(`[data-testid="${row}"]`)][0]!.querySelectorAll('button').forEach((b) => b.textContent!.trim() === text && b.click());
  press('Revogar');
  await settle();
  press('Sim, revogar');
  await settle();
  expect(target.querySelector('.error')).not.toBeNull();
  press('Revogar');
  await settle();
  expect(target.querySelector('[data-testid="row-question"]')).not.toBeNull();
  expect(deletes()).toHaveLength(1);
});

it('Esc closes the question of an invite, not the page', () => {
  s.pendingRevokeInvite = vaultMembers.invites[0]!;
  expect(s.dismiss()).toBe(true);
  expect(s.pendingRevokeInvite).toBeNull();
  s.pendingRevokeFedInvite = federation.invites[0]!;
  expect(s.dismiss()).toBe(true);
  expect(s.dismiss()).toBe(false);
});

it('Esc while an answer is on its way is no cancel: the question stays until the server has answered', async () => {
  let go = () => {};
  vi.spyOn(vaultMembers, 'removeMember').mockImplementation(() => new Promise<void>((r) => (go = r)) as never);
  s.pendingRemove = { user_id: 'u2' } as never;
  const sent = s.confirmRemove();
  expect(s.dismiss()).toBe(true);
  expect(s.pendingRemove).not.toBeNull();
  go();
  await sent;
  expect(s.pendingRemove).toBeNull();
  expect(s.dismiss()).toBe(false);
  s.pendingTransfer = { user_id: 'u2' } as never;
  s.transferSubmitting = true;
  expect(s.dismiss()).toBe(true);
  expect(s.pendingTransfer).not.toBeNull();
});

it('removing a person, a federated member and a role: one request each, pressed twice', async () => {
  const calls: string[] = [];
  const slow = (n: string) => async () => void (calls.push(n), await new Promise((r) => setTimeout(r, 5)));
  vi.spyOn(vaultMembers, 'removeMember').mockImplementation(slow('person') as never);
  vi.spyOn(federation, 'removeMember').mockImplementation(slow('fed') as never);
  vi.spyOn(vaultMembers, 'deleteRole').mockImplementation(slow('role') as never);
  s.pendingRemove = { user_id: 'u2' } as never;
  s.pendingRemoveFedMember = { member_key: 'k' } as never;
  s.pendingDeleteRole = { id: 'r' } as never;
  await Promise.all([s.confirmRemove(), s.confirmRemove()]);
  await Promise.all([s.confirmRemoveFedMember(), s.confirmRemoveFedMember()]);
  await Promise.all([s.confirmDeleteRole(), s.confirmDeleteRole()]);
  expect(calls).toEqual(['person', 'fed', 'role']);
});
