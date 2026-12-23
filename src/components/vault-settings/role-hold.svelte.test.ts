// @vitest-environment jsdom
//
// Security: what an existing person may do never changes on one key. The
// select only holds the choice; the request goes out after "Mudar papel".

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import FederationTab from './FederationTab.svelte';
import PeopleTab from './PeopleTab.svelte';
import { VaultSettingsController } from './settings.svelte.ts';
import { federation } from '../../lib/federation.svelte.ts';
import { vaultMembers } from '../../lib/vaultmembers.svelte.ts';
import { ApiError } from '../../lib/types.ts';

const ROLES = [{ id: 'r-ad', name: 'Admin' }, { id: 'r-ed', name: 'Editor' }, { id: 'r-vw', name: 'Leitor' }] as any[];
const KEY = 'bia@https://notas.example.org';
let target: HTMLElement;
let cmp: Record<string, any>;
let s: VaultSettingsController;
let send: ReturnType<typeof vi.fn>;

const one = <T extends HTMLElement>(sel: string) => target.querySelector<T>(sel)!;
const select = () => one<HTMLSelectElement>('.rows select');
const settle = async () => {
  await new Promise((r) => setTimeout(r, 0));
  await tick();
  flushSync();
};
function pick(v: string): void {
  select().value = v;
  select().dispatchEvent(new Event('change', { bubbles: true }));
  flushSync();
}

const PAGES = [
  { name: 'person', view: PeopleTab as any, props: {}, sent: ['u2', 'r-ad'], stub: () => ((vaultMembers as any).changeRole = send) },
  { name: 'federated member', view: FederationTab as any, props: { ready: true }, sent: [KEY, 'r-ad', 'Admin'], stub: () => ((federation as any).changeMemberRole = send) },
];

describe.each(PAGES)('the role of a $name', ({ view, props, sent, stub }) => {
  beforeEach(() => {
    send = vi.fn(async () => {});
    stub();
    vaultMembers.roles = ROLES;
    vaultMembers.invites = [];
    vaultMembers.members = [{ vault_id: 'v', user_id: 'u2', role_id: 'r-ed', role_name: 'Editor', username: 'bia', display_name: 'Bia', capabilities: [], joined_at: '2026-01-02T00:00:00Z' }] as any;
    federation.members = [{ member_key: KEY, role_id: 'r-ed', role_name: 'Editor', joined_at: '2026-01-02T00:00:00Z' }] as any;
    s = new VaultSettingsController();
    Object.defineProperty(s, 'canManageMembers', { value: true });
    target = document.body.appendChild(document.createElement('div'));
    cmp = mount(view, { target, props: { s, ...props } });
    flushSync();
  });
  afterEach(() => {
    void unmount(cmp);
    target.remove();
    delete (vaultMembers as any).changeRole;
    delete (federation as any).changeMemberRole;
    vaultMembers.members = [];
    vaultMembers.roles = [];
    federation.members = [];
  });

  it('choosing sends nothing: the row asks with both roles, and only the answer sends', async () => {
    pick('r-vw');
    pick('r-ad'); // arrow keys walk through roles
    await settle();
    expect(send).not.toHaveBeenCalled();
    expect(one('[data-testid="role-ask"]').textContent).toMatch(/de Editor para Admin\?/);
    one('[data-testid="role-yes"]').click();
    await settle();
    expect(send.mock.calls).toEqual([sent]);
    expect(target.querySelector('[data-testid="role-ask"]')).toBeNull();
  });
  it('Cancelar, Esc and choosing the old one again put it back and send nothing', async () => {
    pick('r-ad');
    [...target.querySelectorAll('button')].find((b) => b.textContent === 'Cancelar')!.click();
    flushSync();
    expect(select().value).toBe('r-ed');
    pick('r-ad');
    expect(s.dismiss()).toBe(true);
    flushSync();
    expect(select().value).toBe('r-ed');
    pick('r-ad');
    pick('r-ed');
    expect(target.querySelector('[data-testid="role-ask"]')).toBeNull();
    await settle();
    expect(send).not.toHaveBeenCalled();
  });
  it('a role deleted while it asked is not sent; one the server refuses goes back', async () => {
    pick('r-ad');
    vaultMembers.roles = ROLES.slice(1);
    flushSync();
    one('[data-testid="role-yes"]').click();
    await settle();
    expect(send).not.toHaveBeenCalled();
    vaultMembers.roles = ROLES;
    flushSync();
    send.mockRejectedValueOnce(new ApiError(403, { error: 'forbidden' }));
    pick('r-vw');
    one('[data-testid="role-yes"]').click();
    await settle();
    expect(select().value).toBe('r-ed');
    expect(target.querySelector('.error')).not.toBeNull();
  });
});
