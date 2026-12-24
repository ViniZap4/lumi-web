// Book webhooks and the event log on the public API (docs/SPEC-EVENTS.md
// §3–§5, §7.3, §11 "Book UI"). Lazy: only Configurações do livro →
// Integrações imports it.
//
// Security notes:
// - The server never returns a URL or a secret in a list: only the host
//   and a masked path (`url_masked`). The one exception is the `secret`
//   of a creation or a rotation (`whsec_…`), shown once by the caller
//   and never stored here.
// - Every /webhooks route is session only (`lpk_` agents get 403
//   agent_forbidden) and needs `webhook.manage`; creation, rotation,
//   resume and widening need a fresh step-up (428 step_up_required).

import { answered, type ApiClient } from '../api.ts';

export type WebhookStatus = 'active' | 'paused' | 'disabled';
export type DisabledReason = 'failing' | 'owner_lost_access' | 'gone' | 'admin' | 'policy';
export type DeliveryState = 'pending' | 'ok' | 'dead' | 'dropped';

export interface WebhookFilter {
  prefix?: string;
  kinds?: string[];
}

/** A subscription as the API shows it (`webhooks.SubView`). */
export interface Webhook {
  id: string;
  vault_id?: string;
  owner_id: string;
  host: string;
  url_masked: string;
  types: string[];
  filter: WebhookFilter;
  scope: string;
  ordered: boolean;
  status: WebhookStatus | string;
  disabled_reason?: DisabledReason | string;
  sub_seq: number;
  last_success_at?: string;
  failing_since?: string;
  rotating: boolean;
  created_at: string;
  pending: number;
  dead: number;
  success_rate_24h: number | null;
}

/** A creation or a rotation: the secret is shown once. */
export interface WebhookCreated {
  subscription: Webhook;
  secret: string;
}

/** One delivery (never a payload: ids, type, status code, attempts). */
export interface WebhookDelivery {
  id: number;
  event_id: string;
  type: string;
  sub_seq: number;
  state: DeliveryState | string;
  attempts: number;
  status?: number;
  error?: string;
  latency_ms?: number;
  created_at: string;
  updated_at: string;
}

export interface WebhookTestResult {
  ok: boolean;
  status?: number;
  error?: string;
  latency_ms: number;
}

/** The Integrations "Registro de eventos" toggle (§2.1). */
export interface EventLogState {
  log: boolean;
  enabled: boolean;
  head: number;
  floor: number;
}

export interface CreateWebhookInput {
  url: string;
  types: string[];
  filter?: WebhookFilter;
}

/**
 * The event families a book subscription picks from (§2.3). Ids are
 * wire values and never translated; `webhook.ping` and `actor.erased`
 * are always delivered and are not offered.
 */
export const EVENT_CHOICES = ['note.*', 'issue.changed', 'comment.added', 'file.*', 'changeset.*', 'vault.*'] as const;
export type EventChoice = (typeof EVENT_CHOICES)[number];
/** A new subscription's types (§3). */
export const DEFAULT_TYPES: readonly EventChoice[] = ['note.*', 'issue.changed'];

/** Rotation overlap bounds (§4): default 24 h, 1 h – 7 d. */
export const OVERLAP_HOURS = [1, 24, 72, 168] as const;

const enc = encodeURIComponent;
const base = (vaultID: string) => `/api/vaults/${enc(vaultID)}`;
const one = (vaultID: string, id: string) => `${base(vaultID)}/webhooks/${enc(id)}`;

/**
 * The URL check the form runs before sending (§3): https, ≤ 2048
 * bytes, no userinfo, no fragment. The server checks again and adds the
 * SSRF guard (§8); this only spares a round trip.
 */
export function urlProblem(raw: string): 'empty' | 'https' | 'shape' | null {
  const s = raw.trim();
  if (!s) return 'empty';
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return 'shape';
  }
  if (u.protocol !== 'https:') return 'https';
  if (u.username || u.password || u.hash || s.includes('#') || new TextEncoder().encode(s).length > 2048) return 'shape';
  return null;
}

/** A filter prefix as the server stores it (`NormalizePrefix`): book
 *  relative, ending in "/"; null when it would be refused. "" = none. */
export function normalizePrefix(raw: string): string | null {
  let p = raw.trim();
  if (!p) return '';
  p = p.replace(/^\/+/, '');
  if (!p.endsWith('/')) p += '/';
  if (p.length > 1024 || p.includes('\\') || p.startsWith('.')) return null;
  for (const seg of p.slice(0, -1).split('/')) if (seg === '' || seg === '.' || seg === '..') return null;
  return p;
}

export async function listWebhooks(c: ApiClient, vaultID: string): Promise<Webhook[]> {
  const r = await c.request<{ items?: Webhook[] }>(`${base(vaultID)}/webhooks`);
  return Array.isArray(r?.items) ? r.items : [];
}

export function createWebhook(c: ApiClient, vaultID: string, input: CreateWebhookInput): Promise<WebhookCreated> {
  const body: Record<string, unknown> = { url: input.url.trim(), types: input.types, scope: 'ids' };
  if (input.filter?.prefix) body.filter = { prefix: input.filter.prefix };
  return c.request<WebhookCreated>(`${base(vaultID)}/webhooks`, { method: 'POST', body });
}

/** Pause (no step-up) or resume (step-up; a disabled one is re-verified). */
export function setWebhookStatus(c: ApiClient, vaultID: string, id: string, status: 'active' | 'paused'): Promise<Webhook> {
  return c.request<Webhook>(one(vaultID, id), { method: 'PATCH', body: { status } });
}

export function deleteWebhook(c: ApiClient, vaultID: string, id: string): Promise<void> {
  return answered((signal) => c.request<void>(one(vaultID, id), { method: 'DELETE', signal }));
}

export function rotateWebhook(c: ApiClient, vaultID: string, id: string, overlapHours = 24): Promise<WebhookCreated> {
  return c.request<WebhookCreated>(`${one(vaultID, id)}/rotate`, { method: 'POST', body: { overlap_seconds: overlapHours * 3600 } });
}

export function testWebhook(c: ApiClient, vaultID: string, id: string): Promise<WebhookTestResult> {
  return c.request<WebhookTestResult>(`${one(vaultID, id)}/test`, { method: 'POST' });
}

export async function listDeliveries(c: ApiClient, vaultID: string, id: string): Promise<WebhookDelivery[]> {
  const r = await c.request<{ items?: WebhookDelivery[] }>(`${one(vaultID, id)}/deliveries`);
  return Array.isArray(r?.items) ? r.items : [];
}

export function redeliver(c: ApiClient, vaultID: string, id: string, deliveryID: number): Promise<void> {
  return c.request<void>(`${one(vaultID, id)}/deliveries/${enc(String(deliveryID))}/redeliver`, { method: 'POST' });
}

/** Resets every dead delivery to pending; answers how many. */
export async function redrive(c: ApiClient, vaultID: string, id: string): Promise<number> {
  const r = await c.request<{ count?: number }>(`${one(vaultID, id)}/redrive`, { method: 'POST' });
  return typeof r?.count === 'number' ? r.count : 0;
}

export function getEventLog(c: ApiClient, vaultID: string): Promise<EventLogState> {
  return c.request<EventLogState>(`${base(vaultID)}/event-log`);
}

export function setEventLog(c: ApiClient, vaultID: string, on: boolean): Promise<EventLogState> {
  return c.request<EventLogState>(`${base(vaultID)}/event-log`, { method: 'PUT', body: { log: on } });
}

/** POST /api/auth/step-up on the book's account (SPEC-ENTERPRISE §13.4). */
export function stepUp(c: ApiClient, body: { password: string; method?: 'totp' | 'recovery'; code?: string }): Promise<unknown> {
  return c.request<unknown>('/api/auth/step-up', { method: 'POST', body });
}
