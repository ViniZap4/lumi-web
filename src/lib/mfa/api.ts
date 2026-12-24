// The signed-in MFA routes (SPEC-ENTERPRISE §13, server internal/mfa).
// Lazy: only Settings → Conta → Segundo fator imports it. Secrets, codes
// and recovery codes pass through memory only: never logged or stored.

import { answered } from '../api.ts';
import { ApiError } from '../types.ts';
import { uiState } from '../uistate.svelte.ts';
import { accounts } from '../accounts.svelte.ts';

/** The slice of ApiClient these routes need (a fake in tests). */
export interface MfaClient {
  request<T>(path: string, opts?: { method?: string; body?: unknown; signal?: AbortSignal }): Promise<T>;
}

export interface MfaFactor {
  id: string;
  kind: string;
  name: string;
  created_at: string;
  last_used_at: string | null;
}

export interface MfaStatus {
  factors: MfaFactor[];
  recovery_remaining: number;
  required: boolean;
  policy: string;
  enrolment_available: boolean;
  /** "mfa_enrolment" on an enrolment-only session. */
  restricted?: string;
}

export interface TotpEnrolment {
  id: string;
  secret: string;
  otpauth_uri: string;
}

/** GET /api/auth/mfa; null when the server has no MFA routes (404). */
export async function mfaStatus(c: MfaClient): Promise<MfaStatus | null> {
  try {
    const s = await c.request<MfaStatus>('/api/auth/mfa');
    return { ...s, factors: Array.isArray(s?.factors) ? s.factors : [] };
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}

/** After a password sign-in (the login view, lazy): an enrolment-only
 *  session (§13.3) opens Conta → Segundo fator. Kept off the shell. */
export async function openIfRestricted(accountKey: string, c: MfaClient = accounts.client(accountKey)): Promise<boolean> {
  try {
    const s = await mfaStatus(c);
    if (s?.restricted !== 'mfa_enrolment') return false;
    uiState.openSettings('accounts');
    return true;
  } catch {
    return false;
  }
}

/** POST /api/auth/mfa/totp → the seed, shown once (428 step_up_required
 *  when the account already has a factor). */
export function beginTotp(c: MfaClient): Promise<TotpEnrolment> {
  return c.request<TotpEnrolment>('/api/auth/mfa/totp', { method: 'POST', body: {} });
}

/** POST /api/auth/mfa/totp/:id/confirm {code} → recovery codes on the
 *  first factor. */
export async function confirmTotp(c: MfaClient, id: string, code: string): Promise<string[] | null> {
  const r = await c.request<{ recovery_codes?: unknown }>(`/api/auth/mfa/totp/${encodeURIComponent(id)}/confirm`, {
    method: 'POST',
    body: { code },
  });
  return codesOf(r?.recovery_codes);
}

/** DELETE /api/auth/mfa/factors/:id (step-up). */
export function removeFactor(c: MfaClient, id: string): Promise<void> {
  return answered((signal) => c.request<void>(`/api/auth/mfa/factors/${encodeURIComponent(id)}`, { method: 'DELETE', signal }));
}

/** POST /api/auth/mfa/recovery-codes (step-up): voids the old set. */
export async function regenerateCodes(c: MfaClient): Promise<string[]> {
  const r = await c.request<{ recovery_codes?: unknown }>('/api/auth/mfa/recovery-codes', { method: 'POST' });
  return codesOf(r?.recovery_codes) ?? [];
}

/** POST /api/auth/step-up {password, method?, code?} → a 5-minute mark. */
export function stepUp(c: MfaClient, body: { password: string; method?: 'totp' | 'recovery'; code?: string }): Promise<unknown> {
  return c.request('/api/auth/step-up', { method: 'POST', body });
}

function codesOf(v: unknown): string[] | null {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : null;
}

/** The base32 seed in groups of 4 for reading aloud or typing. */
export function groupSecret(secret: string): string {
  return (secret.replace(/\s+/g, '').match(/.{1,4}/g) ?? []).join(' ');
}

/** Only the otpauth://totp/ scheme is ever rendered as a link. */
export function safeOtpauth(uri: string): string | null {
  return /^otpauth:\/\/totp\//i.test(uri) ? uri : null;
}

/** Digits only, at most 6 (codes are typed or pasted with spaces). */
export function cleanCode(v: string): string {
  return v.replace(/\D+/g, '').slice(0, 6);
}
