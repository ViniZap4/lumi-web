// AI control surface, shell side (docs/SPEC-AI.md §4.1, §11).
//
// The web never runs AI: it is only where a person mints agent tokens,
// manages consent, sets a book's policy, approves an agent's destructive
// or tainted write and undoes an agent's change. Everything with weight
// (the confirmation dialog, the activity inbox, the token sheet) lives in
// the lazy `lib/ai/` chunk. The shell keeps only:
//   - the member-visible banner rule for shared books with AI on (§4.1),
//     fed by one `GET …/ai-policy` per opened book per session;
//   - the switch that loads the AI chunk: an `ai.*` feed event, or a
//     per-device hint that an account has agent tokens (set by Settings →
//     IA e agentes). With AI unused nothing loads and nothing renders.

import type { ApiClient } from './api.ts';
import type { AIChangesetEvent, AIConfirmEvent } from './feed.ts';
import { ApiError } from './types.ts';
import tb from './i18n/catalog/aiShell.ts';
import { fmt } from './i18n/core.svelte.ts';

/** Accounts (keys) that hold agent tokens on this device. */
export const AI_HINT_KEY = 'lumi.ai.accounts.v1';
/** Banners dismissed in this tab (vault id → dismissed text). */
export const AI_BANNER_DISMISS_KEY = 'lumi.ai.banner.v1';

export type AIPolicy = 'off' | 'read' | 'allowed';

/** `GET /api/vaults/:vault/ai-policy` (SPEC-AI §4.1). */
export interface AIPolicyView {
  policy: AIPolicy | null;
  effective: AIPolicy;
  shared: boolean;
  set_by?: string;
  set_by_username?: string;
  set_at?: string;
}

/** The banner every member of a shared book sees while AI is on there
 *  (SPEC-AI §4.1); null when none is due. */
export function aiBannerText(v: AIPolicyView | null | undefined): string | null {
  if (!v || !v.shared || v.effective === 'off') return null;
  const who = v.set_by_username?.trim() || tb.someAdmin;
  const mode = v.effective === 'read' ? tb.read : tb.readWrite;
  return fmt(tb.banner, { who, mode });
}

type InboxModule = typeof import('./ai/inbox.svelte.ts');

export function store(name: 'localStorage' | 'sessionStorage'): Storage | null {
  try {
    return (globalThis as any)[name] ?? null;
  } catch {
    return null;
  }
}

function readJSON<T>(s: Storage | null, key: string, fallback: T): T {
  try {
    const raw = s?.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function writeJSON(s: Storage | null, key: string, v: unknown): void {
  try {
    s?.setItem(key, JSON.stringify(v));
  } catch {
    // private mode / quota: the hint is a convenience only
  }
}

export class AIShell {
  /** The AI chunk is loaded and its overlay mounted. */
  awake = $state(false);
  /** Book policy views fetched this session (null = none / unknown). */
  policies = $state<Record<string, AIPolicyView | null>>({});
  private dismissed = $state<Record<string, string>>(readJSON(store('sessionStorage'), AI_BANNER_DISMISS_KEY, {}));
  private inbox: Promise<InboxModule> | null = null;
  private inflight = new Map<string, Promise<void>>();
  private readonly loader: () => Promise<InboxModule>;

  constructor(loader: () => Promise<InboxModule> = () => import('./ai/inbox.svelte.ts')) {
    this.loader = loader;
  }

  /** Loads the AI chunk (once) and mounts the overlay. */
  load(): Promise<InboxModule> {
    this.awake = true;
    return (this.inbox ??= this.loader().catch((e) => {
      this.inbox = null;
      throw e;
    }));
  }

  /** `ai.confirm` / `ai.changeset` from an account's feed. */
  onFeed(key: string, ev: AIChangesetEvent | AIConfirmEvent): void {
    void this.load().then((m) => m.aiInbox.onFeed(key, ev), () => {});
  }

  /** Feed (re)connected: confirmations may have arrived meanwhile. */
  onHello(key: string): void {
    if (this.awake) void this.load().then((m) => m.aiInbox.loadPending(key), () => {});
  }

  /** Boot: accounts with agent tokens fetch their pending confirmations. */
  boot(accountKeys: string[]): void {
    const hinted = this.hinted();
    const keys = accountKeys.filter((k) => hinted.includes(k));
    if (keys.length === 0) return;
    void this.load().then((m) => {
      for (const k of keys) void m.aiInbox.loadPending(k);
    }, () => {});
  }

  hinted(): string[] {
    const v = readJSON<unknown>(store('localStorage'), AI_HINT_KEY, []);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  }

  // ---- banner (SPEC-AI §4.1) ------------------------------------------------

  banner(vaultID: string | null | undefined): string | null {
    if (!vaultID) return null;
    const text = aiBannerText(this.policies[vaultID]);
    return text && this.dismissed[vaultID] !== text ? text : null;
  }

  /** Hides the banner for this tab; a different policy shows it again. */
  dismiss(vaultID: string): void {
    const text = aiBannerText(this.policies[vaultID]);
    if (!text) return;
    this.dismissed = { ...this.dismissed, [vaultID]: text };
    writeJSON(store('sessionStorage'), AI_BANNER_DISMISS_KEY, this.dismissed);
  }

  /** Fetches the book's policy once per session (`force` after a
   *  `vault.updated` naming `ai_policy`). Servers without the AI layer
   *  (404) and non-members simply have no banner. */
  checkPolicy(vaultID: string, client: ApiClient | null, force = false): Promise<void> {
    if (!client || (!force && vaultID in this.policies)) return Promise.resolve();
    const running = this.inflight.get(vaultID);
    if (running && !force) return running;
    const p = client
      .request<AIPolicyView>(`/api/vaults/${encodeURIComponent(vaultID)}/ai-policy`)
      .then(
        (v) => this.setPolicy(vaultID, v && typeof v === 'object' && typeof v.effective === 'string' ? v : null),
        (e) => {
          // Offline: ask again next time; anything else: no banner.
          if (!(e instanceof ApiError && e.status === 0)) this.setPolicy(vaultID, null);
        },
      )
      .finally(() => {
        if (this.inflight.get(vaultID) === p) this.inflight.delete(vaultID);
      });
    this.inflight.set(vaultID, p);
    return p;
  }

  setPolicy(vaultID: string, v: AIPolicyView | null): void {
    this.policies = { ...this.policies, [vaultID]: v };
  }

  /** Sign-out / tests. */
  reset(): void {
    this.policies = {};
    this.inflight.clear();
  }
}

export const aiShell = new AIShell();
