// @vitest-environment jsdom
//
// Security: no form that gives access to a book starts on a role. The
// role list opens with Admin, so a preset one would hand the whole book to
// whoever is typed in, on a single Enter. Invites, federated members and
// groups; the requests after a choice are the same as before.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';

const grants = vi.hoisted(() => ({ listGrants: vi.fn(), listGroups: vi.fn(), putGrant: vi.fn(), deleteGrant: vi.fn(), stepUp: vi.fn() }));
vi.mock('../../lib/enterprise-api.ts', () => grants);

import FederationTab from './FederationTab.svelte';
import GroupGrants from './GroupGrants.svelte';
import InvitesTab from './InvitesTab.svelte';
import { VaultSettingsController } from './settings.svelte.ts';
import { federation } from '../../lib/federation.svelte.ts';
import { vaultMembers } from '../../lib/vaultmembers.svelte.ts';
import { ApiError } from '../../lib/types.ts';
import { vaults } from '../../lib/vaults.svelte.ts';

const ROLES = [{ id: 'r-ad', name: 'Admin' }, { id: 'r-ed', name: 'Editor' }, { id: 'r-vw', name: 'Viewer' }] as any[];
const KEY = 'bia@https://notas.example.org';

let target: HTMLElement;
let undo: (() => void)[];
let createInvite: ReturnType<typeof vi.fn>;
let addMember: ReturnType<typeof vi.fn>;

const one = <T extends HTMLElement>(sel: string) => target.querySelector<T>(sel)!;
const role = () => one<HTMLSelectElement>('[data-testid="new-grant-role"]');
async function settle(): Promise<void> {
  for (let i = 0; i < 4; i++) {
    await tick();
    await new Promise((r) => setTimeout(r, 0));
  }
  flushSync();
}
function set(el: HTMLInputElement | HTMLSelectElement, value: string): void {
  el.value = value;
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  flushSync();
}
function put(obj: object, key: string, value: unknown): void {
  const was = Object.getOwnPropertyDescriptor(obj, key);
  Object.defineProperty(obj, key, { value, configurable: true, writable: true });
  undo.push(() => (was ? Object.defineProperty(obj, key, was) : delete (obj as any)[key]));
}
function controller(): VaultSettingsController {
  const s = new VaultSettingsController();
  for (const k of ['canInvite', 'canManageMembers', 'canFederate', 'ready']) Object.defineProperty(s, k, { value: true });
  undo.push($effect.root(() => s.install()));
  flushSync();
  return s;
}
function show(view: any, props: Record<string, unknown>): void {
  const c = mount(view, { target, props });
  undo.push(() => void unmount(c));
  flushSync();
}

beforeEach(() => {
  undo = [];
  target = document.createElement('div');
  document.body.appendChild(target);
  createInvite = vi.fn(async () => ({ url: 'https://x/?invite=t' }));
  addMember = vi.fn(async () => {});
  put(vaultMembers, 'createInvite', createInvite);
  put(federation, 'addMember', addMember);
  vaultMembers.roles = ROLES;
  vaultMembers.invites = [];
  for (const f of Object.values(grants)) f.mockReset();
});
afterEach(() => {
  for (const f of undo.reverse()) f();
  vaultMembers.roles = [];
  target.remove();
});

/** The button is off, says why, and stays reachable. */
function reason(btn: HTMLButtonElement): string | null {
  const id = btn.getAttribute('aria-describedby');
  return id && document.getElementById(id)!.textContent;
}
function expectHeld(btn: HTMLButtonElement): void {
  expect(role().value).toBe('');
  expect(role().selectedOptions[0]!.textContent).toBe('Escolha o papel…');
  expect(btn.getAttribute('aria-disabled')).toBe('true');
  expect(btn.disabled).toBe(false);
  expect(reason(btn)).toBe('Escolha um papel para continuar.');
}

const FORMS = [
  {
    name: 'invite',
    open: async () => {
      const s = controller();
      s.openCreateForm();
      show(InvitesTab, { s });
      return s;
    },
    sent: () => createInvite,
    request: [expect.objectContaining({ role_id: 'r-ed', max_uses: 1, email_hint: undefined })],
  },
  {
    name: 'federated member',
    open: async () => {
      const s = controller();
      show(FederationTab, { s, ready: true });
      set(one<HTMLInputElement>('input[placeholder="username@https://server"]'), KEY);
      return s;
    },
    sent: () => addMember,
    request: [KEY, 'r-ed'],
  },
];

describe.each(FORMS)('$name', ({ open, sent, request }) => {
  const form = () => role().closest('form')!;
  const btn = () => form().querySelector<HTMLButtonElement>('button[type="submit"]')!;

  it('starts with no role; Enter and a click send nothing', async () => {
    await open();
    expectHeld(btn());
    form().requestSubmit(); // Enter in a field
    btn().click();
    await settle();
    expect(sent()).not.toHaveBeenCalled();
  });

  it('sends the chosen role, once, and the next one starts empty', async () => {
    const s = await open();
    set(role(), 'r-ed');
    expect(btn().getAttribute('aria-disabled')).toBe('false');
    btn().click();
    await settle();
    expect(sent().mock.calls).toEqual([request]);
    expect([s.inviteRoleID, s.fedMemberRoleID]).toEqual(['', '']);
  });

  it('a role deleted meanwhile goes back to none, never to another', async () => {
    await open();
    set(role(), 'r-ed');
    vaultMembers.roles = ROLES.filter((r) => r.id !== 'r-ed');
    await settle();
    expectHeld(btn());
    form().requestSubmit();
    await settle();
    expect(sent()).not.toHaveBeenCalled();
  });
});

it('group: no role at first, a click sends nothing; then exactly the chosen one', async () => {
  grants.listGrants.mockResolvedValue([]);
  grants.listGroups.mockResolvedValue([{ id: 'g1', slug: 'ops', name: 'Operações' }]);
  grants.putGrant.mockResolvedValue({});
  show(GroupGrants, { vaultID: 'v1', canManage: true, roles: ROLES });
  await settle();
  set(target.querySelectorAll('select')[0]!, 'g1');
  const btn = one<HTMLButtonElement>('.add button');
  expectHeld(btn);
  btn.click();
  await settle();
  expect(grants.putGrant).not.toHaveBeenCalled();
  set(role(), 'r-vw');
  btn.click();
  await settle();
  expect(grants.putGrant.mock.calls).toEqual([['v1', { subject_kind: 'group', subject_id: 'g1', role_id: 'r-vw' }]]);
  expect(role().value).toBe('');
});

it('group: while the password is asked, what it confirms cannot change', async () => {
  grants.listGrants.mockResolvedValue([]);
  grants.listGroups.mockResolvedValue([{ id: 'g1', slug: 'ops', name: 'Operações' }, { id: 'g2', slug: 'eng', name: 'Engenharia' }]);
  grants.putGrant.mockRejectedValueOnce(new ApiError(428, { error: 'step_up_required' })).mockResolvedValue({});
  grants.stepUp.mockResolvedValue({ expires_at: '' });
  show(GroupGrants, { vaultID: 'v1', canManage: true, roles: ROLES });
  await settle();
  set(target.querySelectorAll('select')[0]!, 'g1');
  set(role(), 'r-ad');
  const btn = one<HTMLButtonElement>('.add button');
  btn.click();
  await settle();
  expect(one('[data-testid="step-up"]')).not.toBeNull();
  expect([...target.querySelectorAll<HTMLSelectElement>('.add select')].map((x) => x.disabled)).toEqual([true, true]);
  expect(btn.disabled).toBe(true);
  set(one<HTMLInputElement>('[data-testid="step-up"] input[type="password"]'), 'segredo');
  one<HTMLFormElement>('[data-testid="step-up"]').requestSubmit();
  await settle();
  await settle();
  const sent = { subject_kind: 'group', subject_id: 'g1', role_id: 'r-ad' };
  expect(grants.putGrant.mock.calls).toEqual([['v1', sent], ['v1', sent]]);
  expect(role().disabled).toBe(false);
  expect(role().value).toBe('');
});

it('a role alone is not enough: the button says what else is missing and sends nothing', async () => {
  grants.listGrants.mockResolvedValue([]);
  grants.listGroups.mockResolvedValue([{ id: 'g1', slug: 'ops', name: 'Operações' }]);
  show(GroupGrants, { vaultID: 'v1', canManage: true, roles: ROLES });
  await settle();
  set(role(), 'r-vw');
  const add = one<HTMLButtonElement>('.add button');
  expect([add.disabled, reason(add)]).toEqual([false, 'Escolha a quem dar acesso para continuar.']);
  add.click();
  await settle();
  expect(grants.putGrant).not.toHaveBeenCalled();
});
it('a federated member without a key: the same', async () => {
  const s = controller();
  show(FederationTab, { s, ready: true });
  set(role(), 'r-vw');
  const btn = role().closest('form')!.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  expect([btn.disabled, reason(btn)]).toEqual([false, 'Preencha a chave do membro para continuar.']);
  btn.click();
  await settle();
  expect(addMember).not.toHaveBeenCalled();
});

it('Esc closes the invite form and forgets its role', () => {
  const s = controller();
  s.openCreateForm();
  show(InvitesTab, { s });
  set(role(), 'r-ad');
  expect(s.dismiss()).toBe(true);
  flushSync();
  expect(s.createOpen).toBe(false);
  s.openCreateForm();
  flushSync();
  expect(role().value).toBe('');
});

it('transferring the book starts with nobody chosen and always asks', () => {
  const s = controller();
  const send = vi.fn();
  put(vaults, 'transferOwnership', send);
  expect(s.transferTargetID).toBe('');
  s.openTransferConfirm();
  expect(s.pendingTransfer).toBeNull();
  expect(send).not.toHaveBeenCalled();
});
