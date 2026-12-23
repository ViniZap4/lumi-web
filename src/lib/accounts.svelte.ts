// Account registry (SPEC-LIVROS §2.2, web / W1).
//
// An account is (server_url, username). Several accounts per server
// are allowed (owner decision 22/11/2026). The only secret is the
// session token — passwords are never stored.
//
// Token storage:
//   - "Lembrar neste aparelho" OFF (the default, owner decision): the
//     account lives only in this tab — metadata + token sealed with the
//     device key in sessionStorage, so it survives a reload of the tab
//     but disappears when the tab closes. (sessionStorage cannot hold a
//     CryptoKey, so the key stays in IndexedDB; without IndexedDB the
//     key is in-memory and the session dies with the page.)
//   - ON: IndexedDB `accounts`, token sealed with the non-extractable
//     `device-key` (see storage.ts for what this does and does NOT
//     protect against — in short: not XSS).
//
// Tokens are held in a private Map, never in reactive state, so they
// can't leak through devtools state inspection of the $state graph or
// into components.

import { ApiClient, createClient, type RestOutcome } from './api.ts';
import { ApiError, type SessionUser } from './types.ts';
import { accountKey } from './books-model.ts';
import { SERVER_LOCKED, serverAllowed } from './fixed-server.ts';
import t from './i18n/catalog/auth.ts';
import {
  getDeviceKey,
  openDurableStore,
  seal,
  unseal,
  type DurableStore,
  type Sealed,
} from './storage.ts';

/** The pre-wave-2 session key (SPEC-LIVROS §2.5); only ever deleted now. */
export const LEGACY_SESSION_KEY = 'lumi.v2.session';

export interface AccountMeta {
  server_url: string;
  username: string;
  user_id: string;
  display_name: string;
  added_at: string;
  expires_at: string | null;
  remember: boolean;
  /** Ed25519 key from GET /api/info, when the server exposes it. */
  public_key?: string | null;
}

export type AccountStatus = 'ok' | 'needs_login';

export interface Account extends AccountMeta {
  key: string;
  status: AccountStatus;
  statusReason: string | null;
}

interface StoredAccount {
  meta: AccountMeta;
  token: Sealed | null;
}

/** Set and removed at once: tells the other tabs which account left. */
export const ACCOUNT_LEFT_KEY = 'lumi.account.left';
/** Accounts whose stored row went because "Lembrar neste aparelho" was
 *  turned off, and when: not a sign-out (`gone`). Only a hash: they chose
 *  not to be remembered. A sign-out, or being remembered again, takes the
 *  mark away; so does a day. */
export const UNKEPT_KEY = 'lumi.account.unkept';
const UNKEPT_MS = 24 * 3600 * 1000;
const HASH = /^[0-9a-f]{64}$/;
async function hashOf(key: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}
export const TAB_ACCOUNTS_KEY = 'lumi.tab.accounts.v1';

export interface AccountHooks {
  onNeedsLogin?: (key: string) => void;
  onOutcome?: (key: string, outcome: RestOutcome, err?: ApiError) => void;
  /** Before the row goes: what must be known if this tab closes halfway.
   *  `onRemoved` gets the answer. */
  onRemoving?: (account: Account) => string | undefined;
  /** `account` = the row as it was right before removal. */
  onRemoved?: (key: string, account?: Account, mark?: string) => void;
  onAdded?: (key: string) => void;
}

export interface AccountRegistryDeps {
  durable?: DurableStore;
  tab?: Storage | null;
  legacy?: Storage | null;
  fetch?: typeof fetch;
  now?: () => Date;
}

function safeStorage(name: 'localStorage' | 'sessionStorage'): Storage | null {
  try {
    return (globalThis as any)[name] ?? null;
  } catch {
    return null;
  }
}

export class AccountRegistry {
  list = $state<Account[]>([]);
  ready = $state(false);
  /** Accounts of other servers on this device, in a fixed-server build
   *  (LUMI-365): never contacted nor listed, and never deleted. */
  held = $state<AccountMeta[]>([]);

  /** Whether the session of a sign-in made here is on this device, so that a
   *  reload keeps it. Absent: not known (yet). False: this tab's memory only
   *  (plain http has no WebCrypto; a full or refused storage). */
  stored = $state.raw<Readonly<Record<string, boolean>>>({});

  /** Accounts whose server could not be reached the last time. */
  readonly silent = new Set<string>();
  /** Accounts this tab knows to have a stored row (`gone`). */
  private kept = new Set<string>();
  private tokens = new Map<string, string>();
  private clients = new Map<string, ApiClient>();
  private hooks: AccountHooks = {};
  private deps: Required<Omit<AccountRegistryDeps, 'fetch'>> & Pick<AccountRegistryDeps, 'fetch'>;
  private keyP: Promise<CryptoKey> | null = null;

  constructor(deps: AccountRegistryDeps = {}) {
    this.deps = {
      durable: deps.durable ?? openDurableStore(),
      tab: deps.tab === undefined ? safeStorage('sessionStorage') : deps.tab,
      legacy: deps.legacy === undefined ? safeStorage('localStorage') : deps.legacy,
      fetch: deps.fetch,
      now: deps.now ?? (() => new Date()),
    };
  }

  setHooks(h: AccountHooks): void {
    this.hooks = h;
  }

  private deviceKey(): Promise<CryptoKey> {
    if (!this.keyP) {
      this.keyP = getDeviceKey(this.deps.durable).catch((e) => {
        this.keyP = null;
        throw e;
      });
    }
    return this.keyP;
  }

  // ---- lifecycle -------------------------------------------------------------

  /** Load remembered + tab accounts and purge the legacy session. */
  async init(): Promise<void> {
    const loaded: Account[] = [];
    const held: AccountMeta[] = [];
    const add = async (s: StoredAccount) => {
      const key = accountKey(s.meta.server_url, s.meta.username);
      if (loaded.some((a) => a.key === key)) return;
      if (SERVER_LOCKED && !serverAllowed(s.meta.server_url)) {
        if (!held.some((m) => accountKey(m.server_url, m.username) === key)) held.push(s.meta);
        return;
      }
      let status: AccountStatus = 'needs_login';
      if (s.token) {
        try {
          this.tokens.set(key, await unseal(await this.deviceKey(), s.token, key));
          status = 'ok';
        } catch {
          // Device key rotated / profile copied: the token is unusable.
        }
      }
      loaded.push({ ...s.meta, key, status, statusReason: status === 'ok' ? null : t.reason.signInAgain });
    };

    try {
      for (const s of await this.deps.durable.getAll<StoredAccount>('accounts')) {
        this.kept.add(accountKey(s.meta.server_url, s.meta.username));
        await add(s);
      }
    } catch (e) {
      this.unread = true;
      console.warn('accounts: durable load failed', e);
    }
    for (const s of this.readTab()) {
      this.tabCache.set(accountKey(s.meta.server_url, s.meta.username), s);
      await add(s);
    }
    this.held = held;
    this.list = loaded;
    this.purgeLegacy();
    void this.markUnkept();
    this.ready = true;
  }

  /** §2.5: the pre-wave-2 single session (`lumi.v2.session`, sealed
   *  with a key derived from constants in the source) is no longer
   *  migrated: its removal date passed. Any leftover blob is deleted
   *  unread, so an obfuscated token never lingers on the device. */
  private purgeLegacy(): void {
    try {
      this.deps.legacy?.removeItem(LEGACY_SESSION_KEY);
    } catch {
      // ignore
    }
  }

  /** The stored accounts could not be read whole: whose data this browser
   *  keeps is not known, so no boot sweep may delete any. */
  unread = false;

  /** Every account on this device, the `held` ones included: what the boot
   *  sweeps must keep the data of. */
  get known(): AccountMeta[] {
    return [...this.list, ...this.held];
  }

  // ---- queries ---------------------------------------------------------------

  get(key: string): Account | null {
    return this.list.find((a) => a.key === key) ?? null;
  }

  /** Token for `key` — only for transports that need it verbatim (the
   *  editor WebSocket's ?token=, a server-side constraint of the Yjs
   *  route). Never store or log the result. */
  tokenFor(key: string): string | null {
    return this.tokens.get(key) ?? null;
  }

  hasToken(key: string): boolean {
    return this.tokens.has(key);
  }

  user(key: string): SessionUser | null {
    const a = this.get(key);
    return a ? { id: a.user_id, username: a.username, display_name: a.display_name } : null;
  }

  /** The account-bound API client. Its 401 handler only touches this
   *  account. */
  client(key: string): ApiClient {
    let c = this.clients.get(key);
    if (c) return c;
    const a = this.get(key);
    const serverUrl = a?.server_url ?? key.slice(0, key.lastIndexOf('#'));
    c = createClient(serverUrl, () => this.tokens.get(key) ?? null, {
      fetch: this.deps.fetch,
      onUnauthorized: () => this.markNeedsLogin(key, t.reason.sessionExpired),
      onOutcome: (o, e) => {
        this.silent[o === 'network' ? 'add' : 'delete'](key);
        this.hooks.onOutcome?.(key, o, e);
      },
    });
    this.clients.set(key, c);
    return c;
  }

  /** Whether the account's server answers now, whatever it says. */
  async answers(key: string, signal?: AbortSignal): Promise<boolean> {
    return this.client(key).me(signal).then(() => true, (e) => e instanceof ApiError && e.status > 0);
  }

  /** Anonymous client for a server (login, register, /api/info). */
  anonymous(serverUrl: string): ApiClient {
    return createClient(serverUrl, () => null, { fetch: this.deps.fetch });
  }

  /** Account already registered on a server answering `publicKey`
   *  under a different URL (§2.1 duplicate detection). */
  findByPublicKey(publicKey: string | null | undefined, exceptUrl: string): Account | null {
    if (!publicKey) return null;
    return this.list.find((a) => a.public_key === publicKey && a.server_url !== exceptUrl) ?? null;
  }

  // ---- mutations -------------------------------------------------------------

  /** Add or re-authenticate an account. Re-login of an existing key
   *  keeps `added_at` (it decides dedupe ties) and replaces the token. */
  async add(meta: AccountMeta, token: string): Promise<Account> {
    if (!serverAllowed(meta.server_url)) throw new ApiError(0, { error: 'other_server' });
    const key = accountKey(meta.server_url, meta.username);
    const prev = this.get(key);
    const full: AccountMeta = { ...meta, added_at: prev?.added_at ?? meta.added_at };
    this.know(key);
    this.tokens.set(key, token);
    const acct: Account = { ...full, key, status: 'ok', statusReason: null };
    this.list = prev ? this.list.map((a) => (a.key === key ? acct : a)) : [...this.list, acct];
    await this.persist(key, prev?.remember, true);
    this.hooks.onAdded?.(key);
    return acct;
  }

  /** 401 / session.ended / editor auth failure. Idempotent. Only this
   *  account is affected. */
  markNeedsLogin(key: string, reason: string = t.reason.sessionExpired): void {
    const a = this.get(key);
    if (!a) return;
    this.know(key);
    const had = this.tokens.delete(key);
    if (a.status === 'needs_login' && !had) return;
    this.list = this.list.map((x) => (x.key === key ? { ...x, status: 'needs_login', statusReason: reason } : x));
    void this.persist(key);
    this.hooks.onNeedsLogin?.(key);
  }

  /** "Sair de @user neste navegador": best-effort server logout, then forget the
   *  account (token, metadata) locally. */
  async signOut(key: string): Promise<void> {
    if (this.tokens.has(key)) {
      try {
        await this.client(key).logout();
      } catch {
        // offline / already expired: local removal still happens
      }
    }
    await this.forget(key);
  }

  /** Remembered accounts whose stored row is gone: another tab signed them
   *  out while this one slept (its `storage` event never came). A row that
   *  cannot be read says nothing. */
  async gone(): Promise<string[]> {
    const out: string[] = [];
    // Read again when missing: it may have been written in between.
    const missing = async (k: string) => this.kept.has(k) && (await this.deps.durable.get('accounts', k)) === undefined;
    try {
      for (const k of [...this.kept]) if ((await missing(k)) && (await missing(k))) out.push(k);
    } catch {
      return [];
    }
    const off = this.unkept();
    const left: string[] = [];
    for (const k of out) if (!((await hashOf(k).catch(() => '')) in off)) left.push(k);
    return left;
  }

  private unkept(): Record<string, number> {
    try {
      const v = JSON.parse(this.deps.legacy?.getItem(UNKEPT_KEY) ?? '{}');
      return v && typeof v === 'object' ? v : {};
    } catch {
      return {};
    }
  }
  /** Marks `key`, or takes its mark away; the old ones go each time (and
   *  those with a name, of the first version). */
  private async markUnkept(key?: string, on = false): Promise<void> {
    // No crypto (plain http): no mark, never the name.
    const h = key && (await hashOf(key).catch(() => ''));
    const now = this.deps.now().getTime();
    const next = Object.entries(this.unkept()).filter(([k, at]) => k !== h && HASH.test(k) && now - at < UNKEPT_MS);
    if (h && on) next.push([h, now]);
    try {
      if (next.length) this.deps.legacy?.setItem(UNKEPT_KEY, JSON.stringify(Object.fromEntries(next)));
      else this.deps.legacy?.removeItem(UNKEPT_KEY);
    } catch {
      // storage full / disabled
    }
  }

  /** Another tab signed it out: over here too, and no row of it stays, not
   *  in this tab either. */
  left(key: string, reason: string): void {
    this.markNeedsLogin(key, reason);
    this.kept.delete(key);
    this.tabCache.delete(key);
    this.writeTab();
  }

  async forget(key: string): Promise<void> {
    this.kept.delete(key);
    this.silent.delete(key);
    const removed = this.get(key) ?? undefined;
    const mark = removed && this.hooks.onRemoving?.(removed);
    this.tokens.delete(key);
    this.clients.delete(key);
    this.list = this.list.filter((a) => a.key !== key);
    // With the row, which does not wait for it; both before the others hear.
    const unmarked = this.markUnkept(key);
    try {
      await this.deps.durable.delete('accounts', key);
    } catch {
      // ignore
    }
    await unmarked;
    this.writeTab();
    try {
      // The other tabs hear it (a `storage` event); nothing stays stored.
      this.deps.legacy?.setItem(ACCOUNT_LEFT_KEY, key);
      this.deps.legacy?.removeItem(ACCOUNT_LEFT_KEY);
    } catch {
      // ignore
    }
    this.hooks.onRemoved?.(key, removed, mark);
  }

  // ---- persistence -------------------------------------------------------------

  private readTab(): StoredAccount[] {
    try {
      const raw = this.deps.tab?.getItem(TAB_ACCOUNTS_KEY);
      const arr = raw ? (JSON.parse(raw) as StoredAccount[]) : [];
      return Array.isArray(arr) ? arr : [];
    } catch {
      this.unread = true;
      return [];
    }
  }

  private tabCache = new Map<string, StoredAccount>();

  private know(key: string, stored?: boolean): void {
    if (this.stored[key] === stored) return;
    const { [key]: _, ...rest } = this.stored;
    this.stored = stored === undefined ? rest : { ...rest, [key]: stored };
  }

  /** False: the tab's storage did not take it. */
  private writeTab(): boolean {
    for (const [k, s] of [...this.tabCache]) {
      if (!serverAllowed(s.meta.server_url)) continue; // held
      const a = this.get(k);
      if (!a || a.remember) this.tabCache.delete(k);
    }
    try {
      const arr = [...this.tabCache.values()];
      if (arr.length === 0) this.deps.tab?.removeItem(TAB_ACCOUNTS_KEY);
      else this.deps.tab?.setItem(TAB_ACCOUNTS_KEY, JSON.stringify(arr));
      return !!this.deps.tab;
    } catch {
      // storage full / disabled: the session just won't survive reload
      return false;
    }
  }

  private async persist(key: string, previouslyRemembered?: boolean, signIn = false): Promise<void> {
    const a = this.get(key);
    if (!a) return;
    const meta: AccountMeta = {
      server_url: a.server_url,
      username: a.username,
      user_id: a.user_id,
      display_name: a.display_name,
      added_at: a.added_at,
      expires_at: a.expires_at,
      remember: a.remember,
      public_key: a.public_key ?? null,
    };
    let sealed: Sealed | null = null;
    const token = this.tokens.get(key);
    if (token) {
      try {
        sealed = await seal(await this.deviceKey(), token, key);
      } catch (e) {
        console.warn('accounts: cannot seal token; it will not survive reload', e);
      }
    }
    const rec: StoredAccount = { meta, token: sealed };
    let written = false;
    if (a.remember) {
      this.tabCache.delete(key);
      this.writeTab();
      try {
        // Only a sign-in makes a row: another tab may have signed out.
        await this.deps.durable[signIn ? 'put' : 'update']('accounts', key, rec);
        // Read back in a transaction of its own: the write is through.
        written = signIn && (await this.deps.durable.get<StoredAccount>('accounts', key))?.token?.ct === sealed?.ct;
        if (signIn) {
          this.kept.add(key);
          await this.markUnkept(key);
        }
      } catch (e) {
        console.warn('accounts: durable write failed', e);
      }
    } else {
      if (previouslyRemembered) {
        this.kept.delete(key);
        await this.markUnkept(key, true); // before the row goes: another tab may look
        try {
          await this.deps.durable.delete('accounts', key);
        } catch {
          // ignore
        }
      }
      this.tabCache.set(key, rec);
      written = this.writeTab();
    }
    // The key that opens the token is in the durable store in both cases.
    if (signIn && token && this.tokens.get(key) === token) this.know(key, written && !!sealed && !this.deps.durable.volatile);
  }
}

export const accounts = new AccountRegistry();
