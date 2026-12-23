// Books registry store (SPEC-LIVROS §2.3–§2.4, §5; web / W2).
//
// "Livro" is the UI word; underneath every book is a server vault
// bound to exactly one (server_url, account). The registry rows are
// persisted next to their account: books of remembered accounts in
// IndexedDB `books`, books of tab-only accounts in sessionStorage — a
// "don't remember me" sign-in leaves no book names on disk.
//
// The legacy `vaults` store stays as the view-facing facade (list of
// vault DTOs + selected vault id) so existing components keep working;
// this store drives it.

import { accessLevel, bookGroup, type AccessLevel, type BookGroup } from './book-access.ts';
import { accounts as defaultAccounts, type AccountRegistry } from './accounts.svelte.ts';
import {
  bookAccountKey,
  bookForShortcut,
  groupByServer,
  reconcileBooks,
  resolveActive,
  selectorOrder,
  sortBooks,
  switchBinding,
  SORT_STEP,
  type AccountVaults,
  type Alternate,
  type Book,
} from './books-model.ts';
import { moveInGroup } from './home/books-order.ts';
import { openDurableStore, type DurableStore } from './storage.ts';
import { offlineStore as defaultOfflineStore, scopeKey, type OfflineStore } from './offline-store.ts';
import { sessionWorks } from './wipe-debt.ts';
import { serverLabel } from './serverurl.ts';
import { accountAt, SERVER_LOCKED, serverAllowed } from './fixed-server.ts';
import { fmt, plural } from './i18n/core.svelte.ts';
import t from './i18n/catalog/booksShell.ts';
import { errorMessage } from './error-message.ts';
import { vaults } from './vaults.svelte.ts';
import type { Vault, VaultAccess } from './types.ts';
import { dropTraces, setReaders } from './account-traces.ts';
import { setClientResolver, type ApiClient } from './api.ts';

export const ACTIVE_BOOK_KEY = 'lumi.activeBook';
export const ONBOARDING_KEY = 'lumi.onboarding.books.v1';
export const TAB_BOOKS_KEY = 'lumi.tab.books.v1';
/** Suffix of a fixed-server build's row beside another server's (LUMI-365). */
const FIXED_ROW = '@fixed';

export interface Banner {
  id: string;
  kind: 'added' | 'dedupe' | 'severed' | 'info';
  text: string;
  vault_id?: string;
}

export interface BooksDeps {
  accounts?: AccountRegistry;
  durable?: DurableStore;
  tab?: Storage | null;
  local?: Storage | null;
  now?: () => Date;
  /** Last-known vault DTOs per account (offline navigation). null = off. */
  offline?: OfflineStore | null;
}

function storage(name: 'localStorage' | 'sessionStorage'): Storage | null {
  try {
    return (globalThis as any)[name] ?? null;
  } catch {
    return null;
  }
}

function describe(e: unknown): string {
  return errorMessage(e);
}

export class BooksStore {
  list = $state<Book[]>([]);
  /** vault_id → other (server, account) pairs (in memory only). */
  alternates = $state<Record<string, Alternate[]>>({});
  /** vault_id → DTO from the bound account. */
  info = $state<Record<string, Vault>>({});
  /** vault_id → can_edit (hello / vault.access / GET /api/vaults). */
  canEdit = $state<Record<string, boolean>>({});
  /** book id → vault.revoked reason. */
  revoked = $state<Record<string, string>>({});
  banners = $state<Banner[]>([]);
  activeID = $state<string | null>(null);
  /** Full-screen books selector ("← Livros" / "Gerenciar livros"). */
  pickerOpen = $state(false);
  /** A book-settings tab to open once the book shell mounts (overview `p`). */
  pendingSettingsTab = $state<string | null>(null);
  /** Início (HOME.md): the launch view and `Space g h`. The active book
   *  stays remembered underneath; opening any book leaves Início. */
  homeOpen = $state(false);
  /** The current account when it has no book to open (LUMI-363): Início
   *  shows it as "atual". Opening any book clears it. */
  bookless = $state<string | null>(null);
  /** The account used before this one (memory only): `Space u Enter`
   *  goes back and forth. */
  previousAccount = $state<string | null>(null);
  /** Accounts whose session the server ended: nothing of their books is
   *  recorded until they sign in again. */
  private ended = $state.raw<Record<string, Promise<void> | null>>({});
  /** init() read every stored row: only then may the boot prune run. */
  complete = false;
  loading = $state(false);
  lastError = $state<string | null>(null);
  ready = $state(false);
  onboardingSeen = $state(true);

  ordered = $derived(selectorOrder(this.list));
  groups = $derived(groupByServer(this.list));
  active = $derived<Book | null>(this.list.find((b) => b.id === this.activeID) ?? null);

  readonly accounts: AccountRegistry;
  private durable: DurableStore;
  private tab: Storage | null;
  private local: Storage | null;
  private now: () => Date;
  private offline: OfflineStore | null;
  /** vault_id → the DTO came from the offline cache, not the server. */
  infoStale = $state<Record<string, boolean>>({});
  /** account key → last GET /api/vaults answer. */
  private sources = new Map<string, AccountVaults>();
  private bannerSeq = 0;
  /** Rows of accounts of other servers (fixed-server build, LUMI-365): not
   *  listed, kept as they are. Book id → row; `tabHeld` came from this tab. */
  private held = new Map<string, Book>();
  private tabHeld: Book[] = [];

  constructor(deps: BooksDeps = {}) {
    this.accounts = deps.accounts ?? defaultAccounts;
    this.durable = deps.durable ?? openDurableStore();
    this.tab = deps.tab === undefined ? storage('sessionStorage') : deps.tab;
    this.local = deps.local === undefined ? storage('localStorage') : deps.local;
    this.now = deps.now ?? (() => new Date());
    this.offline = deps.offline === undefined ? defaultOfflineStore : deps.offline;
  }

  // ---- routing (api.ts module helpers) ----------------------------------------

  accountKeyOf(book: Pick<Book, 'server_url' | 'account'>): string {
    return bookAccountKey(book);
  }

  /** The book is a one-way mirror on its server (icon: book.mirror). */
  isMirror(vaultID: string): boolean {
    return this.info[vaultID]?.federation?.role === 'mirror';
  }

  /** Live view only, never edits: the account lacks note.edit here
   *  (can_edit false) or the book is a read-only mirror on its server. */
  isReadOnly(vaultID: string): boolean {
    return this.canEdit[vaultID] === false || this.info[vaultID]?.federation?.role === 'mirror';
  }

  /** The signed-in account's access level in a book (SPEC-PARTE2 §2.2);
   *  null while nothing is known about it. */
  accessOf(vaultID: string): AccessLevel | null {
    const v = this.info[vaultID];
    const can = this.canEdit[vaultID];
    if (!v && can === undefined) return null;
    const b = this.bookForVault(vaultID);
    const me = b ? this.accounts.get(this.accountKeyOf(b))?.user_id : undefined;
    const level = v?.access?.level ?? null;
    return accessLevel({ mirror: v?.federation?.role === 'mirror', can_edit: can ?? v?.can_edit, role: v?.role ?? null, owner: !!me && v?.owner_user_id === me, level });
  }

  /** The server's book group, if it reports one (§2.2). */
  groupOf(vaultID: string): BookGroup | null {
    const v = this.info[vaultID];
    return bookGroup(v?.group, v?.kind);
  }

  bookForVault(vaultID: string): Book | null {
    return this.list.find((b) => b.vault_id === vaultID) ?? null;
  }

  /** Listed but no longer readable: nothing of it is recorded. */
  isGone(vaultID: string): boolean {
    const b = this.bookForVault(vaultID);
    return !!b && (b.id in this.revoked || !!this.ended[this.accountKeyOf(b)]);
  }

  /** Every book this browser has a row for, another server's included. */
  get stored(): Book[] {
    return [...this.list, ...this.held.values(), ...this.tabHeld];
  }

  /** What this browser keeps about these books goes (LGPD). */
  private async forget(gone: readonly Book[]): Promise<void> {
    if (gone.length) await import('./forget-book.ts').then((m) => m.forgetBooks(gone));
  }

  /** The username of the account a book is bound to ('' when none). */
  usernameFor(vaultID: string | null | undefined): string {
    const b = vaultID ? this.bookForVault(vaultID) : null;
    return (b && this.accounts.get(this.accountKeyOf(b))?.username) || '';
  }

  /** Account key of the active book, else the first usable account. */
  activeAccountKey(): string | null {
    if (this.bookless) return this.bookless;
    const b = this.active;
    if (b) return this.accountKeyOf(b);
    return this.accounts.list.find((a) => a.status === 'ok')?.key ?? this.accounts.list[0]?.key ?? null;
  }

  /** `@user server` of a book whose account is not the current one, for a
   *  cross-book pane's header; '' when it is. */
  otherAccountOf(vaultID: string): string {
    const b = this.bookForVault(vaultID);
    if (!b || this.accountKeyOf(b) === this.activeAccountKey()) return '';
    return accountAt('@' + b.account, serverLabel(b.server_url), ' ');
  }

  /** The book an account switch opens: its most recently opened one, else
   *  the first in the manual order; null when it has none here. */
  lastBookOf(key: string): Book | null {
    const own = this.ordered.filter((b) => this.accountKeyOf(b) === key && !this.revoked[b.id]);
    return own.reduce<Book | null>((best, b) => (!best || (b.last_opened_at ?? '') > (best.last_opened_at ?? '') ? b : best), null);
  }

  /** Make `key` the current account: open its last book, or Início when it
   *  has none. Never waits for unsent edits: sessions keep their own
   *  account (lib/session-pool.ts). False for an unknown account. */
  switchAccount(key: string): boolean {
    if (!this.accounts.get(key)) return false;
    const b = this.lastBookOf(key);
    if (b) this.setActive(b.id);
    else {
      this.leaveAccount(key);
      this.bookless = key;
      this.openHome();
    }
    return true;
  }

  private leaveAccount(next: string): void {
    const was = this.activeAccountKey();
    if (was && was !== next) this.previousAccount = was;
  }

  clientForVault(vaultID: string): ApiClient | null {
    const b = this.bookForVault(vaultID);
    if (b) {
      const key = this.accountKeyOf(b);
      return this.accounts.get(key) ? this.accounts.client(key) : null;
    }
    // Not a book yet (e.g. just created/joined, list not reconciled):
    // only unambiguous with a single account.
    if (this.accounts.list.length === 1) return this.accounts.client(this.accounts.list[0].key);
    return null;
  }

  installResolver(): void {
    setClientResolver({
      forVault: (id) => this.clientForVault(id),
      active: () => {
        const k = this.activeAccountKey();
        return k ? this.accounts.client(k) : null;
      },
      forAccount: (k) => (this.accounts.get(k) ? this.accounts.client(k) : null),
    });
  }

  // ---- lifecycle -------------------------------------------------------------

  async init(): Promise<void> {
    const rows: Book[] = [];
    let read = true;
    try {
      rows.push(...(await this.durable.getAll<Book>('books')));
    } catch (e) {
      read = false;
      console.warn('books: durable load failed', e);
    }
    try {
      const raw = this.tab?.getItem(TAB_BOOKS_KEY);
      const arr = raw ? (JSON.parse(raw) as Book[]) : [];
      if (Array.isArray(arr)) {
        rows.push(...arr);
        if (SERVER_LOCKED) this.tabHeld = arr.filter((b) => b && !serverAllowed(b.server_url));
      }
    } catch {
      read = false;
    }
    // Accounts without a single row: the rows were never written. No
    // accounts: another tab may have them.
    this.complete = read && !this.accounts.unread && rows.length > 0 && this.accounts.known.length > 0;
    if (SERVER_LOCKED) for (const b of rows) if (b && !serverAllowed(b.server_url)) this.held.set(b.id, b);
    const seen = new Set<string>();
    this.list = sortBooks(
      rows.filter((b) => b && b.kind === 'bound' && b.vault_id && serverAllowed(b.server_url) && !seen.has(b.id) && seen.add(b.id)),
    );
    let wanted: string | null = null;
    try {
      wanted = this.local?.getItem(ACTIVE_BOOK_KEY) ?? null;
      this.onboardingSeen = this.local?.getItem(ONBOARDING_KEY) === '1';
    } catch {
      // ignore
    }
    this.activeID = resolveActive(this.list, wanted)?.id ?? null;
    this.installResolver();
    await this.loadVaultCache();
    this.ready = true;
    this.syncVaults();
  }

  /** A federated book has one id on every server: ours is stored beside a
   *  held row, never over it (`@` sorts after the bare id, so an ordinary
   *  build reads the held row first). */
  private rowKey(id: string): string {
    return SERVER_LOCKED && this.held.has(id) ? id + FIXED_ROW : id;
  }

  /** Delete a book's stored row, in both places it can be: a device that
   *  ran a fixed-server build and an ordinary one may hold `id` and
   *  `id@fixed`. A row of another account stays (it is not this book's). */
  private dropRow(b: Book): void {
    const k = this.rowKey(b.id);
    void this.durable.delete('books', k).catch(() => {});
    if (k === b.id) void this.dropFixedRow(b.id, this.accountKeyOf(b));
  }
  private async dropFixedRow(id: string, key: string): Promise<void> {
    try {
      const r = await this.durable.get<Book>('books', id + FIXED_ROW);
      if (r && this.accountKeyOf(r) === key) await this.durable.delete('books', id + FIXED_ROW);
    } catch {
      // a store that cannot be read has nothing to clean
    }
  }

  /** Last-known vault DTOs (name, slug, role, can_edit) per account, so
   *  the selector and the open book look right before — or without —
   *  the network. Marked stale until GET /api/vaults answers. */
  private async loadVaultCache(): Promise<void> {
    if (!this.offline) return;
    const info: Record<string, Vault> = { ...this.info };
    const canEdit: Record<string, boolean> = { ...this.canEdit };
    const stale: Record<string, boolean> = { ...this.infoStale };
    for (const a of this.accounts.list) {
      if (!a.user_id) continue;
      try {
        const c = await this.offline.getCache<Vault[]>(scopeKey(a.server_url, a.user_id), 'vaults');
        for (const v of c?.value ?? []) {
          const b = this.bookForVault(v.id);
          if (!b || this.accountKeyOf(b) !== a.key || info[v.id]) continue;
          info[v.id] = v;
          stale[v.id] = true;
          if (typeof v.can_edit === 'boolean') canEdit[v.id] = v.can_edit;
        }
      } catch {
        // cache is best-effort
      }
    }
    this.info = info;
    this.canEdit = canEdit;
    this.infoStale = stale;
  }

  /** Refresh every account's vault list and reconcile. */
  async refreshAll(): Promise<void> {
    const keys = this.accounts.list.filter((a) => a.status === 'ok').map((a) => a.key);
    this.loading = true;
    this.lastError = null;
    try {
      await Promise.all(keys.map((k) => this.fetchAccount(k)));
      this.reconcile(false);
    } finally {
      this.loading = false;
    }
  }

  /** Refresh one account (sign-in, vault.access, hello with unknown
   *  vaults). `announce` shows "N livros adicionados de host". */
  async refreshAccount(key: string, announce = false): Promise<void> {
    if (await this.fetchAccount(key)) this.reconcile(announce);
  }

  private async fetchAccount(key: string): Promise<boolean> {
    const a = this.accounts.get(key);
    if (!a || a.status !== 'ok') return false;
    try {
      const asked = Date.now();
      const vs = await this.accounts.client(key).listVaults();
      // The account may have left, or its session ended, meanwhile.
      if (this.accounts.get(key)?.status !== 'ok') return false;
      this.sources.set(key, { server_url: a.server_url, username: a.username, added_at: a.added_at, vaults: vs });
      // Signed in again: read once what the end took away is gone.
      const cleaning = this.ended[key];
      if (cleaning) void cleaning.finally(() => this.ended[key] === cleaning && (this.ended = { ...this.ended, [key]: null }));
      // Readable (again): a wipe that did not end must not take what is written
      // from here on.
      if (a.user_id) sessionWorks(scopeKey(a.server_url, a.user_id), vs.map((v) => v.id), asked);
      if (this.offline && a.user_id) {
        void this.offline.putCache(scopeKey(a.server_url, a.user_id), 'vaults', $state.snapshot(vs)).catch(() => {});
      }
      if (vs.some((v) => this.infoStale[v.id])) {
        const st = { ...this.infoStale };
        for (const v of vs) delete st[v.id];
        this.infoStale = st;
      }
      return true;
    } catch (e) {
      this.lastError = `${SERVER_LOCKED ? '@' + a.username : serverLabel(a.server_url)}: ${describe(e)}`;
      return false;
    }
  }

  /** The list follows the servers again (lib/sync.svelte.ts). */
  onReconciled: (() => void) | null = null;

  private reconcile(announce: boolean): void {
    const r = reconcileBooks(this.list, [...this.sources.values()], this.now().toISOString());
    const info: Record<string, Vault> = { ...this.info };
    const canEdit: Record<string, boolean> = { ...this.canEdit };
    for (const b of r.books) {
      const src = this.sources.get(this.accountKeyOf(b));
      const v = src?.vaults.find((x) => x.id === b.vault_id);
      if (v) {
        info[b.vault_id] = v;
        if (typeof v.can_edit === 'boolean') canEdit[b.vault_id] = v.can_edit;
      }
    }
    const revoked = { ...this.revoked };
    void this.forget(r.books.filter((b) => r.missing.includes(b.id) && !(b.id in revoked)));
    for (const id of r.missing) revoked[id] ??= 'removed';
    // Books that reappeared are no longer revoked.
    for (const b of r.books) if (!r.missing.includes(b.id) && revoked[b.id] === 'removed') {
      const src = this.sources.get(this.accountKeyOf(b));
      if (src?.vaults.some((v) => v.id === b.vault_id)) delete revoked[b.id];
    }
    this.list = r.books;
    this.alternates = r.alternates;
    this.info = info;
    this.canEdit = canEdit;
    this.revoked = revoked;
    for (const d of r.dedupe) {
      this.pushBanner({
        kind: 'dedupe',
        vault_id: d.vault_id,
        text: fmt(t.banner.dedupe, { others: d.others.map(serverLabel).join(', '), bound: SERVER_LOCKED ? '@' + this.bookForVault(d.vault_id)?.account : serverLabel(d.bound) }),
      });
    }
    if (announce) {
      for (const a of r.added) {
        this.pushBanner({
          kind: 'added',
          text: plural(t.banner.added, a.count, { server: serverLabel(a.server_url) }),
        });
      }
    }
    if (!this.active) this.activeID = resolveActive(this.list, this.activeID)?.id ?? null;
    void this.persist();
    this.syncVaults();
    this.onReconciled?.();
  }

  // ---- selection -------------------------------------------------------------

  /** `look`: only for its settings (lib/settings/visit): it is not the last
   *  book opened, nor the one a reload opens. */
  setActive(id: string, look = false): void {
    const b = this.list.find((x) => x.id === id);
    if (!b) return;
    this.leaveAccount(this.accountKeyOf(b));
    this.bookless = null;
    this.activeID = id;
    this.pickerOpen = false;
    this.homeOpen = false;
    if (look) return this.syncVaults();
    const at = this.now().toISOString();
    this.list = this.list.map((x) => (x.id === id ? { ...x, last_opened_at: at } : x));
    try {
      this.local?.setItem(ACTIVE_BOOK_KEY, id);
    } catch {
      // ignore
    }
    void this.persist();
    this.syncVaults();
  }

  openByVault(vaultID: string | null): void {
    if (vaultID == null) {
      this.openPicker();
      return;
    }
    const b = this.bookForVault(vaultID);
    if (b) this.setActive(b.id);
  }

  /** g1–g9 / ⌃⌘1–9. Returns the book opened, if any. */
  openShortcut(n: number): Book | null {
    const b = bookForShortcut(this.list, n);
    if (b) this.setActive(b.id);
    return b;
  }

  openPicker(): void {
    this.pickerOpen = true;
    this.syncVaults();
  }

  /** Início (`Space g h`, palette "Início", `:inicio`). */
  openHome(): void {
    this.homeOpen = true;
    this.pickerOpen = false;
    this.syncVaults();
  }

  /** Esc on Início with nothing left to clear: back to the open book
   *  (Apple parity). False when no book is open (Início stays). */
  closeHome(): boolean {
    if (!this.homeOpen || !this.active) return false;
    this.homeOpen = false;
    this.bookless = null;
    this.syncVaults();
    return true;
  }

  closePicker(): void {
    if (!this.active && !this.homeOpen) return;
    this.pickerOpen = false;
    this.syncVaults();
  }

  dismissOnboarding(): void {
    this.onboardingSeen = true;
    try {
      this.local?.setItem(ONBOARDING_KEY, '1');
    } catch {
      // ignore
    }
  }

  // ---- mutations -------------------------------------------------------------

  /** Rename for everyone (PATCH /api/vaults/:vault, needs vault.manage). */
  async rename(bookID: string, name: string): Promise<void> {
    const b = this.list.find((x) => x.id === bookID);
    const n = name.trim();
    if (!b || !n) return;
    const v = await this.accounts.client(this.accountKeyOf(b)).renameVault(b.vault_id, n);
    this.applyVaultUpdate(b.vault_id, v ?? { ...(this.info[b.vault_id] as Vault), name: n });
  }

  /** `vault.updated` / rename result: refresh name + DTO cache. */
  applyVaultUpdate(vaultID: string, v: Vault): void {
    this.info = { ...this.info, [vaultID]: v };
    if (typeof v.can_edit === 'boolean') this.canEdit = { ...this.canEdit, [vaultID]: v.can_edit };
    this.list = this.list.map((b) => (b.vault_id === vaultID && v.name ? { ...b, name: v.name } : b));
    void this.persist();
    this.syncVaults();
  }

  /** "Trocar servidor…" (§2.4.5). The caller resets cursor/list cache;
   *  persisted Y.Docs (none on the web today) would be kept. */
  switchServer(bookID: string, alt: Alternate): void {
    const b = this.list.find((x) => x.id === bookID);
    if (!b) return;
    const prevAlt: Alternate = {
      server_url: b.server_url,
      account: b.account,
      federation_role: this.info[b.vault_id]?.federation?.role ?? null,
    };
    void this.forget([b]);
    const nb = switchBinding(b, alt);
    this.list = this.list.map((x) => (x.id === bookID ? nb : x));
    const others = (this.alternates[b.vault_id] ?? []).filter(
      (a) => !(a.server_url === alt.server_url && a.account === alt.account),
    );
    this.alternates = { ...this.alternates, [b.vault_id]: [...others, prevAlt] };
    const src = this.sources.get(bookAccountKey(nb));
    const v = src?.vaults.find((x) => x.id === b.vault_id);
    const info = { ...this.info };
    if (v) info[b.vault_id] = v;
    else delete info[b.vault_id];
    this.info = info;
    const revoked = { ...this.revoked };
    delete revoked[bookID];
    this.revoked = revoked;
    void this.persist();
    this.syncVaults();
  }

  /** "Remover da lista": local only — never deletes the server vault. */
  removeFromList(bookID: string): void {
    const b = this.list.find((x) => x.id === bookID);
    if (!b) return;
    this.list = this.list.filter((x) => x.id !== bookID);
    for (const src of this.sources.values()) src.vaults = src.vaults.filter((v) => v.id !== b.vault_id);
    const revoked = { ...this.revoked };
    delete revoked[bookID];
    this.revoked = revoked;
    this.dropRow(b);
    void this.forget([b]);
    if (this.activeID === bookID) this.activeID = resolveActive(this.list, null)?.id ?? null;
    if (!this.active) this.pickerOpen = true;
    void this.persist();
    this.syncVaults();
  }

  /** Account removed from this device: its books go too (§LGPD). */
  removeAccount(key: string): void {
    dropTraces(key); // now: the tab may close before the rest loads
    this.sources.delete(key);
    if (this.bookless === key) this.bookless = null;
    if (this.previousAccount === key) this.previousAccount = null;
    const gone = this.list.filter((b) => this.accountKeyOf(b) === key);
    void import('./forget-book.ts').then((m) => m.forgetAccount(key, gone));
    for (const b of gone) this.dropRow(b);
    // Its `@fixed` rows whose id the list shows through another account.
    void this.durable.getAll<Book>('books').then((rows) => {
      for (const r of rows) if (r && this.accountKeyOf(r) === key) void this.dropFixedRow(r.id, key);
    }, () => {});
    this.list = this.list.filter((b) => this.accountKeyOf(b) !== key);
    const alts: Record<string, Alternate[]> = {};
    for (const [vid, list] of Object.entries(this.alternates)) {
      const f = list.filter((a) => `${a.server_url}#${a.account}` !== key);
      if (f.length) alts[vid] = f;
    }
    this.alternates = alts;
    if (this.active == null) this.activeID = resolveActive(this.list, null)?.id ?? null;
    void this.persist();
    this.syncVaults();
  }

  /** A vault created through this client: becomes a book right away. */
  addCreated(v: Vault, key: string | null): void {
    const k = key ?? this.activeAccountKey();
    const a = k ? this.accounts.get(k) : null;
    if (!a) return;
    const src = this.sources.get(a.key) ?? { server_url: a.server_url, username: a.username, added_at: a.added_at, vaults: [] };
    src.vaults = [v, ...src.vaults.filter((x) => x.id !== v.id)];
    this.sources.set(a.key, src);
    this.reconcile(false);
  }

  markRevoked(vaultID: string, accountKeyOf: string, reason: string): void {
    const b = this.bookForVault(vaultID);
    // Events for a vault bound to ANOTHER account (an alternate) are
    // ignored (§2.4.4).
    if (!b || this.accountKeyOf(b) !== accountKeyOf) return;
    if (!(b.id in this.revoked)) void this.forget([b]);
    this.revoked = { ...this.revoked, [b.id]: reason };
  }

  /** `session.ended`: its books stay listed, to sign in again; what was
   *  read of them here goes. An expired session (401) never comes here. */
  endAccount(key: string): void {
    dropTraces(key);
    const cleaning = this.forget(this.list.filter((b) => this.accountKeyOf(b) === key)).catch(() => {});
    this.ended = { ...this.ended, [key]: cleaning };
  }

  clearRevoked(vaultID: string): void {
    const b = this.bookForVault(vaultID);
    if (!b || !(b.id in this.revoked)) return;
    const r = { ...this.revoked };
    delete r[b.id];
    this.revoked = r;
  }

  /** `vault.access` (and hello): can_edit and the role, live. */
  setCanEdit(vaultID: string, can: boolean | undefined, role?: string, access?: VaultAccess | null): void {
    const v = this.info[vaultID];
    if (role && v && v.role !== role) this.info = { ...this.info, [vaultID]: { ...v, role } };
    // SPEC-ENTERPRISE §5.5: vault.access carries the same access object.
    if (access && this.info[vaultID]) this.info = { ...this.info, [vaultID]: { ...this.info[vaultID], access } };
    if (typeof can !== 'boolean' || this.canEdit[vaultID] === can) return;
    this.canEdit = { ...this.canEdit, [vaultID]: can };
  }

  pushBanner(b: Omit<Banner, 'id'>): void {
    if (this.banners.some((x) => x.kind === b.kind && x.text === b.text)) return;
    this.banners = [...this.banners, { ...b, id: `b${++this.bannerSeq}` }];
  }

  dismissBanner(id: string): void {
    this.banners = this.banners.filter((b) => b.id !== id);
  }

  /** `J`/`K` on Início (books.move, SPEC-PARTE2 §2.1, LUMI-292): the
   *  book trades places with its neighbour of the same account group in
   *  the manual order (`sort`, per device). `last_opened_at` is never
   *  touched. False when nothing moved. */
  moveBook(id: string, dir: 'up' | 'down', same?: (a: Book, b: Book) => boolean): boolean {
    const next = moveInGroup(this.list, id, dir, false, same);
    if (!next) return false;
    this.list = sortBooks(next);
    void this.persist();
    this.syncVaults();
    return true;
  }

  /** Next `sort` value (passos de 10). */
  nextSort(): number {
    return this.list.reduce((m, b) => Math.max(m, b.sort), 0) + SORT_STEP;
  }

  clear(): void {
    this.list = [];
    this.alternates = {};
    this.info = {};
    this.canEdit = {};
    this.revoked = {};
    this.ended = {};
    this.banners = [];
    this.activeID = null;
    this.bookless = null;
    this.previousAccount = null;
    this.pickerOpen = false;
    this.sources.clear();
    this.syncVaults();
  }

  // ---- persistence + facade ------------------------------------------------------

  private async persist(): Promise<void> {
    const tabRows: Book[] = [...this.tabHeld];
    const here = new Map<string, boolean>();
    const written: [string, string][] = [];
    const present = async (k: string) => !!(await this.durable.get('accounts', k));
    for (const b of this.list) {
      const a = this.accounts.get(this.accountKeyOf(b));
      if (a?.remember) {
        try {
          // Signed out in another tab: its books are not written back.
          if (!here.has(a.key)) here.set(a.key, await present(a.key));
          // Nor one that left the list while this read.
          if (!here.get(a.key) || !this.list.some((x) => x.id === b.id)) continue;
          written.push([a.key, this.rowKey(b.id)]);
          await this.durable.put('books', this.rowKey(b.id), $state.snapshot(b));
        } catch (e) {
          console.warn('books: durable write failed', e);
        }
      } else {
        tabRows.push($state.snapshot(b) as Book);
        // Was it remembered before (account switched to tab-only)?
        this.dropRow(b);
      }
    }
    // Signed out over there while these were written: they go again.
    try {
      const left = new Set<string>();
      for (const k of new Set(written.map(([k]) => k))) if (!(await present(k))) left.add(k);
      for (const [k, row] of written) if (left.has(k)) await this.durable.delete('books', row);
    } catch (e) {
      console.warn('books: durable check failed', e);
    }
    try {
      if (tabRows.length) this.tab?.setItem(TAB_BOOKS_KEY, JSON.stringify(tabRows));
      else this.tab?.removeItem(TAB_BOOKS_KEY);
    } catch {
      // ignore
    }
  }

  /** Drive the legacy `vaults` facade used by existing components. */
  syncVaults(): void {
    vaults.list = this.ordered.map(
      (b) =>
        this.info[b.vault_id] ?? {
          id: b.vault_id,
          slug: '',
          name: b.name,
          created_by: '',
          created_at: b.added_at,
          owner_user_id: '',
        },
    );
    vaults.selectedID = this.pickerOpen || this.homeOpen ? null : (this.active?.vault_id ?? null);
  }
}

export const books = new BooksStore();

setReaders({
  accountOf: (vaultID) => {
    const b = books.bookForVault(vaultID);
    return b && !books.isGone(vaultID) ? books.accountKeyOf(b) : null;
  },
  remembers: (account) => !!defaultAccounts.get(account)?.remember,
});

// Legacy facade hooks: `vaults.load/select/create` route through books.
vaults.hooks = {
  load: () => books.refreshAll(),
  select: (id) => books.openByVault(id),
  created: (v, key) => books.addCreated(v, key ?? null),
};
