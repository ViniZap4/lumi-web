// State and actions of Configurações do livro → Integrações
// (docs/SPEC-EVENTS.md §11 "Book UI"). IntegrationsTab renders it.
//
// Rules this module carries:
// - The signing secret of a creation or rotation lives only in
//   `secret`, in memory, until the person dismisses it ("Já guardei"),
//   the tab closes, or another secret replaces it. It is never written
//   to storage, logs or the list, and no request can fetch it again.
// - A 428 step_up_required parks the action in `stepUp`; the tab asks
//   the password inline and retries once it is fresh.
// - Refusals are calm states, not failures: webhooks off on the server
//   (404), a mirror (403 mirror_read_only), an agent token (403
//   agent_forbidden), a personal book of someone else (403
//   personal_book), no LUMI_SECRET_KEY (409 secret_key_missing / 503).

import type { ApiClient } from '../api.ts';
import { isNoAnswer } from '../api.ts';
import { errorMessage } from '../error-message.ts';
import { ApiError } from '../types.ts';
import { fmt } from '../i18n/core.svelte.ts';
import tw from '../i18n/catalog/webhooks.ts';
import * as api from './api.ts';
import type { EventLogState, Webhook, WebhookDelivery } from './api.ts';

export type Blocked = 'off' | 'mirror' | 'agent' | 'forbidden' | 'personal' | 'error';

/** Why the whole Integrations list cannot be shown, from a list error. */
export function blockedOf(e: unknown): Blocked {
  if (!(e instanceof ApiError)) return 'error';
  if (e.status === 404) return 'off';
  if (e.code === 'mirror_read_only') return 'mirror';
  if (e.code === 'agent_forbidden') return 'agent';
  if (e.code === 'personal_book') return 'personal';
  if (e.status === 403) return 'forbidden';
  return 'error';
}

/** The localized message of an action's refusal (codes never shown raw
 *  unless unmapped validation). */
export function actionMessage(e: unknown): string {
  if (!(e instanceof ApiError)) return tw.errors.generic;
  if (isNoAnswer(e)) return errorMessage(e);
  if (e.code === 'secret_key_missing' || e.status === 503) return tw.errors.secretKey;
  switch (e.code) {
    case 'webhook_limit': return tw.errors.limit;
    case 'endpoint_unverified': return tw.errors.unverified;
    case 'destination_blocked': return tw.errors.blocked;
    case 'mirror_read_only': return tw.unavailable.mirror;
    case 'agent_forbidden': return tw.unavailable.agent;
    case 'personal_book': return tw.unavailable.personal;
    case 'rate_limited': return tw.errors.rateLimited;
    case 'not_found': return tw.errors.notFound;
  }
  if (e.status === 404) return tw.errors.notFound;
  if (e.status === 429) return tw.errors.rateLimited;
  if (e.status === 403) return tw.unavailable.forbidden;
  if (e.status === 400 || e.status === 422) return fmt(tw.errors.invalid, { code: e.code || String(e.status) });
  return tw.errors.generic;
}

export interface ShownSecret {
  webhookID: string;
  host: string;
  value: string;
  /** Set on a rotation: hours the previous secret stays valid. */
  overlapHours?: number;
}

export class Integrations {
  loading = $state(true);
  blocked = $state<Blocked | null>(null);
  items = $state<Webhook[]>([]);
  log = $state<EventLogState | null>(null);
  /** The last action's refusal (role=alert). */
  error = $state<string | null>(null);
  /** A calm result line (role=status). */
  notice = $state<string | null>(null);
  busy = $state(false);
  /** Shown once; see the module comment. */
  secret = $state<ShownSecret | null>(null);
  stepUp = $state<{ retry: () => Promise<void> } | null>(null);
  /** The subscription whose deliveries are open, and them. */
  openID = $state<string | null>(null);
  deliveries = $state<WebhookDelivery[] | null>(null);
  /** Last test outcome per subscription. */
  tests = $state<Record<string, string>>({});

  constructor(readonly client: ApiClient | null, readonly vaultID: string) {}

  async load(): Promise<void> {
    const c = this.client;
    if (!c || !this.vaultID) {
      this.blocked = 'error';
      this.loading = false;
      return;
    }
    const [list, log] = await Promise.allSettled([api.listWebhooks(c, this.vaultID), api.getEventLog(c, this.vaultID)]);
    if (list.status === 'fulfilled') {
      this.items = list.value;
      this.blocked = null;
    } else {
      this.items = [];
      this.blocked = blockedOf(list.reason);
    }
    this.log = log.status === 'fulfilled' ? log.value : null;
    this.loading = false;
  }

  /** Goes up with every action: a list asked for before it is out of date. */
  private asks = 0;

  /** Runs an action; a 428 parks it for the step-up form. */
  private async run(action: () => Promise<void>): Promise<boolean> {
    if (!this.client) return false;
    this.asks++;
    this.error = null;
    this.notice = null;
    this.busy = true;
    try {
      await action();
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.status === 428) {
        this.stepUp = { retry: async () => void (await this.run(action)) };
      } else {
        this.error = actionMessage(e);
        // It may be done: the list tells, and stays when it can't be read.
        if (isNoAnswer(e)) {
          const at = this.asks;
          void api.listWebhooks(this.client, this.vaultID).then((l) => { if (at === this.asks) this.items = l; }, () => {});
        }
      }
      return false;
    } finally {
      this.busy = false;
    }
  }

  /** Step-up done: retry the parked action. */
  async afterStepUp(): Promise<void> {
    const r = this.stepUp?.retry;
    this.stepUp = null;
    await r?.();
  }

  sendStepUp(body: { password: string; method?: 'totp' | 'recovery'; code?: string }): Promise<unknown> {
    if (!this.client) return Promise.reject(new Error('no_account'));
    return api.stepUp(this.client, body);
  }

  async refresh(): Promise<void> {
    if (!this.client) return;
    try {
      this.items = await api.listWebhooks(this.client, this.vaultID);
    } catch (e) {
      this.blocked = blockedOf(e);
    }
  }

  create(input: api.CreateWebhookInput): Promise<boolean> {
    return this.run(async () => {
      const r = await api.createWebhook(this.client!, this.vaultID, input);
      this.secret = { webhookID: r.subscription.id, host: r.subscription.host, value: r.secret };
      await this.refresh();
    });
  }

  rotate(w: Webhook, hours: number): Promise<boolean> {
    return this.run(async () => {
      const r = await api.rotateWebhook(this.client!, this.vaultID, w.id, hours);
      this.secret = { webhookID: w.id, host: w.host, value: r.secret, overlapHours: hours };
      this.replace(r.subscription);
    });
  }

  dismissSecret(): void {
    this.secret = null;
  }

  pause(w: Webhook): Promise<boolean> {
    return this.run(async () => this.replace(await api.setWebhookStatus(this.client!, this.vaultID, w.id, 'paused')));
  }

  resume(w: Webhook): Promise<boolean> {
    return this.run(async () => this.replace(await api.setWebhookStatus(this.client!, this.vaultID, w.id, 'active')));
  }

  remove(w: Webhook): Promise<boolean> {
    return this.run(async () => {
      await api.deleteWebhook(this.client!, this.vaultID, w.id);
      this.items = this.items.filter((x) => x.id !== w.id);
      if (this.openID === w.id) this.closeDeliveries();
      if (this.secret?.webhookID === w.id) this.secret = null;
    });
  }

  /** The ping (§3 "Testar"); 429 is a calm line on the row, not an error. */
  async test(w: Webhook): Promise<void> {
    if (!this.client) return;
    this.error = null;
    try {
      const r = await api.testWebhook(this.client, this.vaultID, w.id);
      this.tests = {
        ...this.tests,
        [w.id]: r.ok
          ? fmt(tw.test.ok, { status: r.status ?? 200, ms: r.latency_ms })
          : fmt(tw.test.failed, { detail: r.error || String(r.status ?? '—') }),
      };
    } catch (e) {
      if (e instanceof ApiError && e.status === 429) this.tests = { ...this.tests, [w.id]: tw.test.rateLimited };
      else this.error = actionMessage(e);
    }
  }

  async openDeliveries(w: Webhook): Promise<void> {
    if (!this.client) return;
    this.openID = w.id;
    this.deliveries = null;
    try {
      this.deliveries = await api.listDeliveries(this.client, this.vaultID, w.id);
    } catch (e) {
      this.deliveries = [];
      this.error = actionMessage(e);
    }
  }

  closeDeliveries(): void {
    this.openID = null;
    this.deliveries = null;
  }

  redeliver(w: Webhook, d: WebhookDelivery): Promise<boolean> {
    return this.run(async () => {
      await api.redeliver(this.client!, this.vaultID, w.id, d.id);
      this.notice = tw.deliveries.queued;
      this.deliveries = (this.deliveries ?? []).map((x) => (x.id === d.id ? { ...x, state: 'pending' } : x));
    });
  }

  redrive(w: Webhook): Promise<boolean> {
    return this.run(async () => {
      const n = await api.redrive(this.client!, this.vaultID, w.id);
      this.notice = fmt(tw.deliveries.redriven, { n });
      this.deliveries = (this.deliveries ?? []).map((x) => (x.state === 'dead' ? { ...x, state: 'pending' } : x));
    });
  }

  setLog(on: boolean): Promise<boolean> {
    return this.run(async () => {
      this.log = await api.setEventLog(this.client!, this.vaultID, on);
    });
  }

  private replace(v: Webhook): void {
    this.items = this.items.map((x) => (x.id === v.id ? v : x));
  }
}
