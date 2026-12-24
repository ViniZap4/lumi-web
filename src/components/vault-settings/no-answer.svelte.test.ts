// @vitest-environment jsdom
//
// The questions of a book's settings while the server says nothing: they hold
// for ANSWER_MS at most, then close, and the lists are read again. Only the
// network is stubbed.

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { accounts } from '../../lib/accounts.svelte.ts';
import { ANSWER_MS, createClient, setClientResolver } from '../../lib/api.ts';
import { books } from '../../lib/books.svelte.ts';
import { federation } from '../../lib/federation.svelte.ts';
import { vaultMembers } from '../../lib/vaultmembers.svelte.ts';
import { vaults } from '../../lib/vaults.svelte.ts';
import GroupGrants from './GroupGrants.svelte';
import SettingsConfirms from './SettingsConfirms.svelte';
import { VaultSettingsController } from './settings.svelte.ts';

const SAID = 'Sem resposta do servidor. Confira a lista antes de repetir.';
const member = { user_id: 'u2', username: 'bia', display_name: 'Bia', role_id: 'r', role_name: 'R', capabilities: [] };
const role = { id: 'r', name: 'Revisão', capabilities: [], is_seed: false };
const link = { id: 'f1', peer_url: 'https://outro.exemplo.org', status: 'active' };
const guest = { member_key: 'joana@https://outro.exemplo.org', role_id: 'r', role_name: 'R' };
const grant = { id: 'g1', subject_kind: 'group', subject_id: 'x', role_id: 'r', role: 'R', group: { slug: 'x', name: 'Equipe' } };
const soon = '2099-01-01T00:00:00Z';

let target: HTMLElement;
let cmp: Record<string, unknown> | null = null;
let s: VaultSettingsController;
let sent: string[];
let quiet: boolean;
let lists: 'answer' | 'never';
const answers: Record<string, unknown> = {
  members: { members: [member] }, roles: { roles: [role] }, invites: { invites: [{ token: 'i1', expires_at: soon, max_uses: 1, use_count: 0 }] },
  federations: { federations: [link] }, 'federation-invites': { invites: [{ token: 'x1' }] }, 'federated-members': { federated_members: [guest] },
  grants: { grants: [grant] }, groups: { groups: [] },
};

beforeEach(async () => {
  sent = [];
  quiet = false;
  lists = 'answer';
  const f = (url: string, init: RequestInit = {}): Promise<Response> => {
    const method = init.method ?? 'GET';
    sent.push(method + ' ' + new URL(url).pathname);
    if (method === 'GET' ? lists === 'never' : quiet) return new Promise((_, no) => init.signal?.addEventListener('abort', () => no(new DOMException('aborted', 'AbortError'))));
    if (method !== 'GET') return Promise.resolve(new Response(null, { status: 204 }));
    return Promise.resolve(new Response(JSON.stringify(answers[url.split('/').pop()!] ?? {}), { status: 200, headers: { 'content-type': 'application/json' } }));
  };
  const client = createClient('https://lumi.example', () => 't', { fetch: f as unknown as typeof fetch });
  setClientResolver({ forVault: () => client, forAccount: () => client, active: () => client } as never);
  vi.spyOn(vaults, 'selectedID', 'get').mockReturnValue('v1');
  vi.spyOn(books, 'clientForVault').mockReturnValue(client);
  vi.spyOn(books, 'bookForVault').mockReturnValue({ id: 'b', vault_id: 'v1' } as never);
  vi.spyOn(accounts, 'client').mockReturnValue(client);
  vi.spyOn(vaults, 'load').mockResolvedValue();
  await vaultMembers.openVault('v1');
  await federation.openVault('v1');
  s = new VaultSettingsController();
  target = document.body.appendChild(document.createElement('div'));
  sent = [];
  vi.useFakeTimers();
});
afterEach(() => {
  if (cmp) void unmount(cmp);
  cmp = null;
  target.remove();
  vaultMembers.clear();
  federation.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
});
const wait = async (ms: number) => {
  await vi.advanceTimersByTimeAsync(ms);
  flushSync();
};

/** name, ask, is it asked, send, what it says, the list it rolls back. */
const cases: [string, (c: VaultSettingsController) => unknown, (c: VaultSettingsController) => unknown, (c: VaultSettingsController) => Promise<void>, (c: VaultSettingsController) => string | null, string][] = [
  ['role', (c) => (c.pendingDeleteRole = role as never), (c) => c.pendingDeleteRole, (c) => c.confirmDeleteRole(), (c) => c.rowError, 'GET /api/vaults/v1/roles'],
  ['transfer', (c) => (c.pendingTransfer = member as never), (c) => c.pendingTransfer, (c) => c.confirmTransfer(), (c) => c.transferError, 'GET /api/vaults/v1/members'],
  ['federation revoke', (c) => (c.pendingRevokeFederation = link as never), (c) => c.pendingRevokeFederation, (c) => c.confirmRevokeFederation(), (c) => c.fedRowError, 'GET /api/vaults/v1/federations'],
  ['federated member', (c) => (c.pendingRemoveFedMember = guest as never), (c) => c.pendingRemoveFedMember, (c) => c.confirmRemoveFedMember(), (c) => c.fedRowError, 'GET /api/vaults/v1/federated-members'],
  ['member', (c) => (c.pendingRemove = member as never), (c) => c.pendingRemove, (c) => c.confirmRemove(), (c) => c.rowError, 'GET /api/vaults/v1/members'],
  ['invite', (c) => (c.pendingRevokeInvite = vaultMembers.invites[0]!), (c) => c.pendingRevokeInvite, (c) => c.confirmRevokeInvite(), (c) => c.rowError, 'GET /api/vaults/v1/invites'],
  ['federation invite', (c) => (c.pendingRevokeFedInvite = federation.invites[0]!), (c) => c.pendingRevokeFedInvite, (c) => c.confirmRevokeFedInvite(), (c) => c.fedRowError, 'GET /api/vaults/v1/federation-invites'],
  ['role of a member', (c) => (c.heldRole = { key: 'u2', name: 'Bia', from: 'R', to: role as never }), (c) => c.heldRole, (c) => c.confirmMemberRole(member as never), (c) => c.rowError, 'GET /api/vaults/v1/members'],
];

it.each(cases)('%s, never answered: held, then closed, said, and the list read again', async (_n, ask, asked, send, said, list) => {
  quiet = true;
  ask(s);
  const p = send(s);
  await wait(ANSWER_MS - 1);
  expect(asked(s)).toBeTruthy();
  expect(sent.filter((x) => !x.startsWith('GET'))).toHaveLength(1);
  await wait(1);
  await p;
  expect(asked(s)).toBeNull();
  expect(said(s)).toBe(SAID);
  expect([s.sending, s.transferSubmitting, s.fedRevokeSubmitting, s.roleSending]).toEqual([false, false, false, false]);
  await wait(0);
  expect(sent).toContain(list);
  // Still there: nobody knows that it is gone.
  expect(vaultMembers.members).toHaveLength(1);
  expect(vaultMembers.roles).toHaveLength(1);
  expect(federation.members).toHaveLength(1);
  // Said once, not by the page as well.
  expect([vaultMembers.lastError, federation.lastError]).toEqual([null, null]);
});

it('a transfer that is done closes at once, though the member list never comes', async () => {
  vi.spyOn(vaults, 'transferOwnership').mockResolvedValue({} as never);
  lists = 'never';
  s.pendingTransfer = member as never;
  await s.confirmTransfer();
  expect(s.pendingTransfer).toBeNull();
  expect(s.transferSubmitting).toBe(false);
});

it('the list asked for first does not undo what was done after it', async () => {
  let late!: (r: Response) => void;
  const client = createClient('https://lumi.example', () => 't', { fetch: ((url: string, init: RequestInit = {}) => (init.method === 'DELETE' ? Promise.resolve(new Response(null, { status: 204 })) : new Promise<Response>((r) => url.endsWith('/members') && (late = r)))) as unknown as typeof fetch });
  setClientResolver({ forVault: () => client, forAccount: () => client, active: () => client } as never);
  void vaultMembers.reread();
  await wait(0);
  await vaultMembers.removeMember('u2');
  late(new Response(JSON.stringify(answers.members), { status: 200, headers: { 'content-type': 'application/json' } }));
  await wait(0);
  expect(vaultMembers.members).toHaveLength(0);
});

it('the federation dialog while it is sent: Esc and a click outside leave it, and after no answer it is gone', async () => {
  quiet = true;
  s.pendingRevokeFederation = link as never;
  cmp = mount(SettingsConfirms, { target, props: { s } });
  flushSync();
  const p = s.confirmRevokeFederation();
  flushSync();
  expect(s.fedRevokeSubmitting).toBe(true);
  expect(s.dismiss()).toBe(true);
  target.querySelector<HTMLElement>('.overlay')!.click();
  flushSync();
  expect(target.querySelector('[role="alertdialog"]')).not.toBeNull();
  await wait(ANSWER_MS);
  await p;
  flushSync();
  expect(target.querySelector('[role="alertdialog"]')).toBeNull();
  // Asked again and not sent, both still close it.
  s.pendingRevokeFederation = link as never;
  flushSync();
  target.querySelector<HTMLElement>('.overlay')!.click();
  expect(s.pendingRevokeFederation).toBeNull();
  s.pendingRevokeFederation = link as never;
  expect(s.dismiss()).toBe(true);
  expect(s.pendingRevokeFederation).toBeNull();
});

it('a group: the question stays while it is sent, "Cancelar" does nothing then, and no answer is said', async () => {
  cmp = mount(GroupGrants, { target, props: { vaultID: 'v1', canManage: true, roles: [role] as never } });
  await wait(0);
  quiet = true;
  const btn = (t: string) => [...target.querySelectorAll('button')].find((b) => b.textContent!.trim() === t);
  btn('Remover')!.click();
  flushSync();
  const [no, yes] = [...target.querySelectorAll<HTMLButtonElement>('.answers button')];
  expect(document.activeElement).toBe(no);
  yes!.click();
  yes!.click();
  flushSync();
  no!.click();
  flushSync();
  expect(target.querySelector('.question')).not.toBeNull();
  expect(sent.filter((x) => x.startsWith('DELETE'))).toHaveLength(1);
  const reads = sent.filter((x) => x.endsWith('/grants')).length;
  await wait(ANSWER_MS);
  await wait(0);
  expect(target.querySelector('.question')).toBeNull();
  expect(target.querySelector('[role="alert"]')!.textContent).toBe(SAID);
  expect(sent.filter((x) => x.endsWith('/grants'))).toHaveLength(reads + 1);
  expect(target.querySelectorAll('[data-testid="grant-row"]')).toHaveLength(1);
});

it.each([
  ['invite', () => vaultMembers.createInvite({ role_id: 'r' } as never), 'GET /api/vaults/v1/invites'],
  ['role', () => vaultMembers.createRole({ name: 'x', capabilities: [] }), 'GET /api/vaults/v1/roles'],
  ['change of a role', () => vaultMembers.updateRole('r', { name: 'x' }), 'GET /api/vaults/v1/roles'],
  ['federation invite', () => federation.createInvite({}), 'GET /api/vaults/v1/federation-invites'],
] as [string, () => Promise<unknown>, string][])('%s, never answered: given up after the limit, and the list read again', async (_n, send, list) => {
  quiet = true;
  const p = send().then(() => null, (e: { code?: string }) => e.code);
  await wait(ANSWER_MS);
  expect(await p).toBe('no_answer');
  await wait(0);
  expect(sent).toContain(list);
  expect(vaultMembers.roles[0]!.name).toBe('Revisão');
  expect([vaultMembers.lastError, federation.lastError]).toEqual([null, null]);
});
