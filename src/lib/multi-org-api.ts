// Several organizations on one server (SPEC-ENTERPRISE §22): every call of
// the web app to those routes. Lazy: nothing loads it on a server that does
// not say `sso_find: true` in /api/info.
//
// - POST /api/auth/sso/find {"domain"} or {"code"}: how a person reaches
//   their organization's provider when the public list does not name it.
//   What is unknown, malformed or without a provider gets one answer, an
//   empty list, and the app says one thing for all of them.
// - POST /api/vaults/:vault/federations/:id/resume: a link that waits since
//   the book changed organization.

import { accounts } from './accounts.svelte.ts';
import { clientFor } from './enterprise-api.ts';
import { ApiError, type Federation } from './types.ts';

export interface FoundProvider {
  id: string;
  display_name: string;
  icon?: string;
}

const DOMAIN = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/;
const CODE = /^[A-Za-z0-9_-]{1,128}$/;

/** The domain in what a person typed, an address or a domain, in the ASCII
 *  form the server reads; null when there is none. What comes before the @
 *  is dropped here: it never leaves the browser. */
export function organizationDomain(typed: string): string | null {
  const d = typed.slice(typed.lastIndexOf('@') + 1).trim().replace(/[>.]+$/, '');
  if (!d || /[\s/\\?#:%]/.test(d)) return null;
  try {
    const host = new URL(`https://${d}/`).hostname;
    return host.length <= 253 && DOMAIN.test(host) ? host : null;
  } catch {
    return null;
  }
}

/** null: the server has no such lookup any more (404), so its public list is whole. */
async function find(serverUrl: string, body: { domain: string } | { code: string }): Promise<FoundProvider[] | null> {
  let r: { providers?: unknown } | null;
  try {
    r = await accounts.anonymous(serverUrl).request<{ providers?: unknown }>('/api/auth/sso/find', { method: 'POST', body, anonymous: true });
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    if (e instanceof ApiError && e.status === 400) return []; // a value it does not read
    throw e;
  }
  return (Array.isArray(r?.providers) ? (r.providers as Partial<FoundProvider>[]) : [])
    .filter((p): p is FoundProvider => typeof p?.id === 'string' && p.id !== '' && typeof p.display_name === 'string' && p.display_name.trim() !== '')
    .map((p) => ({ id: p.id, display_name: p.display_name, ...(typeof p.icon === 'string' ? { icon: p.icon } : {}) }));
}

/** The providers an address or a domain leads to. */
export async function findByDomain(serverUrl: string, typed: string): Promise<FoundProvider[] | null> {
  const domain = organizationDomain(typed);
  return domain ? find(serverUrl, { domain }) : [];
}

/** The providers of an organization's link (`#/entrar/<code>`). */
export async function findByCode(serverUrl: string, code: string): Promise<FoundProvider[] | null> {
  return CODE.test(code) ? find(serverUrl, { code }) : [];
}

/** Resume a link paused with `org_changed`; 409 for any other pause. */
export function resumeFederation(vaultID: string, federationID: string): Promise<Federation> {
  return clientFor(vaultID).request<Federation>(`/api/vaults/${vaultID}/federations/${encodeURIComponent(federationID)}/resume`, { method: 'POST' });
}
