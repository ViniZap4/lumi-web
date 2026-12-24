// Settings → IA e agentes (docs/SPEC-AI.md §2, §5): the account's agent
// tokens (`lpk_`, minted here from the session, shown ONCE) and its
// consent ledger (revoke one, erase all, export). Per account: the
// section works on one account at a time.

import { isNoAnswer } from '../api.ts';
import { errorMessage } from '../error-message.ts';
import type { ApiClient } from '../api.ts';
import { ApiError } from '../types.ts';
import ta from '../i18n/catalog/ai.ts';
import { aiShell, store, writeJSON, AI_HINT_KEY } from '../ai-shell.svelte.ts';
import {
  deleteConsent,
  eraseConsents,
  exportConsents,
  downloadJSON,
  listConsents,
  listTokens,
  mintToken,
  revokeToken,
  scopeFor,
  setConsent,
  type AgentToken,
  type AIConsent,
  type AIScope,
  type ConsentScope,
  type MintResult,
} from './api.ts';

/** Remembers on this device whether an account holds agent tokens, so
 *  the shell loads the AI chunk at boot only for those (SPEC-AI §11). */
export function setAIHint(accountKey: string, hasTokens: boolean): void {
  const cur = aiShell.hinted().filter((k) => k !== accountKey);
  if (hasTokens) cur.push(accountKey);
  if (cur.length) writeJSON(store('localStorage'), AI_HINT_KEY, cur);
  else {
    try {
      store('localStorage')?.removeItem(AI_HINT_KEY);
    } catch {
      // ignore
    }
  }
}

export const EXPIRY_CHOICES = [30, 90, 180, 365] as const;
export const MAX_NAME = 64;

/** The MCP setup the token goes into (SPEC-AI §1, R1). */
export const MCP_ADD_CMD = 'claude mcp add lumi -- lumi mcp';
export const MCP_TOKEN_CMD = 'lumi ai token';

export interface AISettingsDeps {
  client(accountKey: string): ApiClient | null;
  download(data: unknown): void;
  copy(text: string): Promise<void>;
}

const defaultDeps = (): AISettingsDeps => ({
  client: () => null,
  download: (d) => downloadJSON(d),
  copy: (t) => navigator.clipboard.writeText(t),
});

export class AISettings {
  accountKey = $state<string | null>(null);
  tokens = $state<AgentToken[]>([]);
  consents = $state<AIConsent[]>([]);
  loading = $state(false);
  error = $state<string | null>(null);
  unavailable = $state(false);

  // ---- mint form
  name = $state('Claude Code');
  // An agent starts with nothing: no book, and only reading.
  allBooks = $state(false);
  selectedBooks = $state<string[]>([]);
  level = $state<AIScope>('read');
  days = $state<number>(90);
  minting = $state(false);
  mintError = $state<string | null>(null);
  /** The freshly minted secret: shown once, dropped on dismiss. */
  minted = $state<MintResult | null>(null);
  copied = $state(false);
  /** After a mint: ask for consent (minting is not consent, §5). */
  consentAsk = $state<{ provider: string; vaults: Array<string | null> } | null>(null);
  /** The account that minted: the answer to `consentAsk` is recorded there. */
  private askClient: ApiClient | null = null;

  // ---- confirms
  confirmRevoke = $state<string | null>(null);
  confirmErase = $state(false);
  /** An answer is on its way: a second press sends nothing. */
  sending = $state(false);

  private deps: AISettingsDeps;
  /** Goes up with every account opened: an answer for the one before is not for this one. */
  private asked = 0;

  constructor(deps: Partial<AISettingsDeps> = {}) {
    this.deps = { ...defaultDeps(), ...deps };
  }

  get client(): ApiClient | null {
    return this.accountKey ? this.deps.client(this.accountKey) : null;
  }

  get activeTokens(): AgentToken[] {
    return this.tokens.filter((t) => t.active);
  }

  get needsBooks(): boolean {
    return !this.allBooks && this.selectedBooks.length === 0;
  }
  get canMint(): boolean {
    const n = this.name.trim();
    return !this.minting && n.length > 0 && n.length <= MAX_NAME && !this.needsBooks;
  }

  async open(accountKey: string | null): Promise<void> {
    this.accountKey = accountKey;
    this.minted = null;
    this.copied = false;
    this.consentAsk = null;
    this.askClient = null;
    this.mintError = null;
    this.error = null;
    // A question belongs to the account it was asked for.
    this.confirmRevoke = null;
    this.confirmErase = false;
    this.asked++;
    // What was chosen for one account is not carried to another.
    this.allBooks = false;
    this.selectedBooks = [];
    this.level = 'read';
    await this.load();
  }

  async load(): Promise<void> {
    const c = this.client;
    this.tokens = [];
    this.consents = [];
    this.unavailable = false;
    this.loading = !!c;
    if (!c) return;
    const { asked, accountKey } = this;
    const here = (): boolean => asked === this.asked;
    this.error = null;
    try {
      const [tokens, consents] = await Promise.all([listTokens(c), listConsents(c)]);
      if (!here()) return;
      this.tokens = tokens;
      this.consents = consents;
      if (accountKey) setAIHint(accountKey, tokens.some((t) => t.active));
    } catch (e) {
      if (!here()) return;
      if (e instanceof ApiError && (e.status === 404 || e.status === 405)) this.unavailable = true;
      else this.error = describe(e);
    } finally {
      if (here()) this.loading = false;
    }
  }

  toggleBook(vaultID: string): void {
    this.selectedBooks = this.selectedBooks.includes(vaultID)
      ? this.selectedBooks.filter((v) => v !== vaultID)
      : [...this.selectedBooks, vaultID];
  }

  async mint(): Promise<boolean> {
    const c = this.client;
    if (!c || !this.canMint) return false;
    this.minting = true;
    this.changes++;
    this.mintError = null;
    const { asked, accountKey } = this;
    try {
      const books = this.allBooks ? ('*' as const) : [...this.selectedBooks];
      const r = await mintToken(c, {
        name: this.name.trim(),
        runtime: 'mcp',
        books,
        scope: scopeFor(this.level),
        expires_in_days: this.days,
      });
      if (accountKey) setAIHint(accountKey, true);
      // Another account is open: this secret isn't its own.
      if (asked !== this.asked) return false;
      this.changes++;
      this.minted = r;
      this.copied = false;
      this.tokens = [r.agent_token, ...this.tokens.filter((t) => t.id !== r.agent_token.id)];
      // The next token is chosen again.
      this.allBooks = false;
      this.selectedBooks = [];
      this.level = 'read';
      this.askClient = c;
      this.consentAsk = { provider: r.agent_token.provider || 'anthropic', vaults: books === '*' ? [null] : books };
      return true;
    } catch (e) {
      if (asked !== this.asked) return false;
      this.mintError = e instanceof ApiError && e.code === 'too_many_tokens'
        ? ta.errors.tokenLimit
        : describe(e);
      if (isNoAnswer(e)) void this.reread();
      return false;
    } finally {
      this.minting = false;
    }
  }

  async copyToken(): Promise<void> {
    const m = this.minted;
    if (!m) return;
    const ok = await this.deps.copy(m.token).then(() => true, () => false);
    if (this.minted === m) this.copied = ok;
  }

  /** Forget the secret: it is never shown again. */
  dismissMinted(): void {
    this.minted = null;
    this.copied = false;
  }

  async answerConsent(scope: ConsentScope): Promise<void> {
    const c = this.askClient;
    const ask = this.consentAsk;
    this.skipConsent();
    if (!c || !ask) return;
    this.changes++;
    const asked = this.asked;
    try {
      for (const v of ask.vaults) await setConsent(c, ask.provider, v, scope);
      const consents = await listConsents(c);
      if (asked === this.asked) this.consents = consents;
    } catch (e) {
      if (asked === this.asked) this.failed(e);
    }
  }

  skipConsent(): void {
    this.consentAsk = null;
    this.askClient = null;
  }

  /** Goes up with every change: a list asked for before it is out of date. */
  private changes = 0;

  /** Both lists again, in place: they, and the focus in them, stay; nobody waits. */
  private async reread(): Promise<void> {
    const c = this.client;
    if (!c) return;
    const { asked, changes, accountKey } = this;
    const [tokens, consents] = await Promise.all([listTokens(c).catch(() => null), listConsents(c).catch(() => null)]);
    if (asked !== this.asked || changes !== this.changes) return;
    if (tokens) {
      this.tokens = tokens;
      if (accountKey) setAIHint(accountKey, this.activeTokens.length > 0);
    }
    if (consents) this.consents = consents;
  }

  /** Without an answer it may have been done: the lists say. */
  private failed(e: unknown): void {
    this.error = describe(e);
    if (isNoAnswer(e)) void this.reread();
  }

  async revoke(id: string): Promise<void> {
    const c = this.client;
    if (!c || this.sending) return;
    this.sending = true;
    this.changes++;
    this.error = null;
    const { asked, accountKey } = this;
    const here = (): boolean => asked === this.asked;
    try {
      await revokeToken(c, id);
      if (!here()) return;
      this.tokens = this.tokens.map((t) => (t.id === id ? { ...t, active: false, revoked_at: t.revoked_at ?? new Date().toISOString() } : t));
      if (accountKey) setAIHint(accountKey, this.activeTokens.length > 0);
      void this.reread();
    } catch (e) {
      if (here()) this.failed(e);
    } finally {
      this.sending = false;
      if (here()) this.confirmRevoke = null;
    }
  }

  async revokeConsent(id: string): Promise<void> {
    const c = this.client;
    if (!c || this.sending) return;
    this.sending = true;
    this.changes++;
    const asked = this.asked;
    try {
      await deleteConsent(c, id);
      if (asked === this.asked) this.consents = this.consents.filter((x) => x.id !== id);
    } catch (e) {
      if (asked === this.asked) this.failed(e);
    } finally {
      this.sending = false;
    }
  }

  async eraseAll(): Promise<number> {
    const c = this.client;
    if (!c || this.sending) return 0;
    this.sending = true;
    this.changes++;
    const asked = this.asked;
    try {
      const n = await eraseConsents(c);
      if (asked === this.asked) this.consents = [];
      return n;
    } catch (e) {
      if (asked === this.asked) this.failed(e);
      return 0;
    } finally {
      this.sending = false;
      if (asked === this.asked) this.confirmErase = false;
    }
  }

  async exportAll(): Promise<void> {
    const c = this.client;
    if (!c) return;
    const asked = this.asked;
    try {
      this.deps.download(await exportConsents(c));
    } catch (e) {
      if (asked === this.asked) this.error = describe(e);
    }
  }
}

function describe(e: unknown): string {
  if (e instanceof ApiError) {
    if (isNoAnswer(e)) return errorMessage(e);
    if (e.status === 0) return ta.errors.offline;
    if (e.status === 403) return ta.errors.needsSession;
    return e.detail ?? e.code;
  }
  return e instanceof Error ? e.message : ta.errors.unknown;
}
