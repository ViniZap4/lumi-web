// REST of the AI layer (docs/SPEC-AI.md §2.2, §4.1, §5, §6.3; server
// docs/AI.md). Session-only routes: the web is the human control
// surface, it never holds a model key nor an `lpk_` beyond showing a
// freshly minted one once. Plain functions over an account's ApiClient
// so this file stays in the lazy AI chunk (the shell's ApiClient does
// not grow).

import { answered } from '../api.ts';
import type { ApiClient } from '../api.ts';
import type { AIPolicy, AIPolicyView } from '../ai-shell.svelte.ts';
import ta from '../i18n/catalog/ai.ts';

export type AIScope = 'read' | 'write' | 'destructive';
export type AIRuntime = 'mcp' | 'mac' | 'tui' | 'server';
export type ConsentScope = 'always' | 'once' | 'never';

/** A token as listed (never the secret). */
export interface AgentToken {
  id: string;
  prefix: string;
  name: string;
  runtime: AIRuntime | string;
  provider: string;
  books: '*' | string[];
  scope: string[];
  origin: string;
  created_at: string;
  expires_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
  active: boolean;
}

export interface MintInput {
  name: string;
  runtime: AIRuntime;
  provider?: string;
  books: '*' | string[];
  scope: AIScope[];
  expires_in_days?: number;
}

export interface MintResult {
  /** `lpk_…`: shown once, never stored by the web. */
  token: string;
  agent_token: AgentToken;
}

export interface AIConsent {
  id: string;
  provider: string;
  vault_id: string | null;
  scope: ConsentScope;
  created_at: string;
  updated_at: string;
  expires_at?: string;
}

/** `GET /api/ai/confirmations` row. */
export interface ConfirmationView {
  id: string;
  vault_id: string;
  token_id: string;
  run_id: string;
  reasons: string[];
  summary: { ops?: string[]; notes?: string[]; adds_remote_urls?: boolean } | null;
  status: 'pending' | 'approved' | 'denied' | 'expired' | 'used';
  created_at: string;
  expires_at: string;
}

/** The token scope a level grants: each implies the ones below (§2.1). */
export function scopeFor(level: AIScope): AIScope[] {
  if (level === 'destructive') return ['read', 'write', 'destructive'];
  if (level === 'write') return ['read', 'write'];
  return ['read'];
}

/** The highest level in a token's scope. */
export function levelOf(scope: string[]): AIScope {
  if (scope.includes('destructive')) return 'destructive';
  if (scope.includes('write')) return 'write';
  return 'read';
}

const enc = encodeURIComponent;

export async function listTokens(c: ApiClient): Promise<AgentToken[]> {
  const r = await c.request<{ agent_tokens: AgentToken[] }>('/api/agent-tokens');
  return r?.agent_tokens ?? [];
}

export function mintToken(c: ApiClient, input: MintInput): Promise<MintResult> {
  return answered((signal) => c.request<MintResult>('/api/agent-tokens', { method: 'POST', body: input, signal }));
}

export function revokeToken(c: ApiClient, id: string): Promise<void> {
  return answered((signal) => c.request<void>(`/api/agent-tokens/${enc(id)}`, { method: 'DELETE', signal }));
}

export function getPolicy(c: ApiClient, vaultID: string): Promise<AIPolicyView> {
  return c.request<AIPolicyView>(`/api/vaults/${enc(vaultID)}/ai-policy`);
}

/** null = back to the default (personal: allowed, shared: off). */
export function setPolicy(c: ApiClient, vaultID: string, policy: AIPolicy | null): Promise<AIPolicyView> {
  return c.request<AIPolicyView>(`/api/vaults/${enc(vaultID)}/ai-policy`, { method: 'PUT', body: { policy } });
}

export async function listConsents(c: ApiClient): Promise<AIConsent[]> {
  const r = await c.request<{ ai_consents: AIConsent[] }>('/api/ai/consents');
  return r?.ai_consents ?? [];
}

export function setConsent(c: ApiClient, provider: string, vaultID: string | null, scope: ConsentScope): Promise<AIConsent> {
  return answered((signal) => c.request<AIConsent>('/api/ai/consents', { method: 'PUT', body: { provider, vault_id: vaultID, scope }, signal }));
}

export function deleteConsent(c: ApiClient, id: string): Promise<void> {
  return answered((signal) => c.request<void>(`/api/ai/consents/${enc(id)}`, { method: 'DELETE', signal }));
}

export async function eraseConsents(c: ApiClient): Promise<number> {
  const r = await answered((signal) => c.request<{ erased: number }>('/api/ai/consents', { method: 'DELETE', signal }));
  return r?.erased ?? 0;
}

export function exportConsents(c: ApiClient): Promise<unknown> {
  return c.request<unknown>('/api/ai/consents/export');
}

export async function listConfirmations(c: ApiClient): Promise<ConfirmationView[]> {
  const r = await c.request<{ confirmations: ConfirmationView[] }>('/api/ai/confirmations');
  return r?.confirmations ?? [];
}

export function decideConfirmation(c: ApiClient, id: string, approve: boolean): Promise<ConfirmationView> {
  return c.request<ConfirmationView>(`/api/ai/confirmations/${enc(id)}/${approve ? 'approve' : 'deny'}`, { method: 'POST' });
}

/** Saves the consent export as `lumi-ai.json` (browser download). */
export function downloadJSON(data: unknown, filename = 'lumi-ai.json'): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

// ---- pt-BR labels (every client uses the same words) -------------------------

// Label tables are getters over the `ai` catalog: reading them is
// reactive and follows the active language.
export const SCOPE_LABEL: Record<AIScope, string> = {
  get read() { return ta.scope.read; },
  get write() { return ta.scope.write; },
  get destructive() { return ta.scope.destructive; },
};

export const CONSENT_LABEL: Record<ConsentScope, string> = {
  get always() { return ta.consent.always; },
  get once() { return ta.consent.once; },
  get never() { return ta.consent.never; },
};

export const POLICY_LABEL: Record<AIPolicy, string> = {
  get off() { return ta.policy.off; },
  get read() { return ta.policy.read; },
  get allowed() { return ta.policy.allowed; },
};

export function runtimeLabel(r: string): string {
  switch (r) {
    case 'mcp': return ta.runtime.mcp;
    case 'mac': return ta.runtime.mac;
    case 'tui': return ta.runtime.tui;
    case 'server': return ta.runtime.server;
    default: return r || ta.runtime.fallback;
  }
}

export function providerLabel(p: string): string {
  switch (p) {
    case 'anthropic': return ta.provider.anthropic;
    case 'apple': return ta.provider.apple;
    case 'ollama': return ta.provider.ollama;
    default: return p || ta.provider.fallback;
  }
}

/** Why a confirmation is needed, in plain words (SPEC-AI §6.2/§6.3). */
export function reasonLabels(reasons: string[], addsRemoteURLs: boolean): string[] {
  const out: string[] = [];
  for (const r of reasons) {
    if (r === 'destructive') out.push(ta.reason.destructive);
    else if (r === 'tainted') out.push(ta.reason.tainted);
    else out.push(r);
  }
  if (addsRemoteURLs) out.push(ta.reason.remoteURLs);
  return out;
}
