// Book grants, groups and step-up on the public API (SPEC-ENTERPRISE §4.4,
// §6.1, §13.4). Lazy: only Pessoas → Grupos imports it. Routes exist only
// once the server has an organization; callers hide on any error.

import { answered } from './api.ts';
import type { ApiClient } from './api.ts';
import { accounts } from './accounts.svelte.ts';
import { books } from './books.svelte.ts';
import type { BookGrant, OrgGroup } from './types.ts';

/** The client of the account the book is bound to. */
export function clientFor(vaultID: string): ApiClient {
  const b = books.bookForVault(vaultID);
  if (!b) throw new Error('no_account');
  return accounts.client(books.accountKeyOf(b));
}

export async function listGrants(vaultID: string): Promise<BookGrant[]> {
  const r = await clientFor(vaultID).request<{ grants?: BookGrant[] }>(`/api/vaults/${vaultID}/grants`);
  return Array.isArray(r?.grants) ? r.grants : [];
}

export function putGrant(vaultID: string, g: { subject_kind: 'group' | 'org'; subject_id?: string | null; role_id: string; no_inherit?: boolean }): Promise<BookGrant> {
  return answered((signal) => clientFor(vaultID).request<BookGrant>(`/api/vaults/${vaultID}/grants`, { method: 'PUT', body: g, signal }));
}

export function deleteGrant(vaultID: string, grantID: string): Promise<void> {
  return answered((signal) => clientFor(vaultID).request<void>(`/api/vaults/${vaultID}/grants/${encodeURIComponent(grantID)}`, { method: 'DELETE', signal }));
}

/** Groups the caller can see on the book's server. */
export async function listGroups(vaultID: string): Promise<OrgGroup[]> {
  const r = await clientFor(vaultID).request<{ groups?: OrgGroup[] }>('/api/groups');
  return Array.isArray(r?.groups) ? r.groups : [];
}

/** A fresh 5-minute step-up mark on this session (§13.4): the password,
 *  plus the factor when the account has one (401 mfa_required first). */
export function stepUp(vaultID: string, body: { password: string; method?: 'totp' | 'recovery'; code?: string }): Promise<{ expires_at: string }> {
  return clientFor(vaultID).request<{ expires_at: string }>('/api/auth/step-up', { method: 'POST', body });
}
