// Auth facade over the multi-account registry (SPEC-LIVROS W1).
//
// Components keep talking to `auth` (sign in, sign up, invite flows,
// current user), but there is no single global session any more:
//   - `auth.user` is the user of the ACTIVE BOOK's account (what
//     ownership/capability checks in vault views must compare against);
//   - sign-in/up take the server URL and the "Lembrar neste aparelho"
//     flag and ADD an account; other accounts are untouched;
//   - session loss is per account (`handleSessionLost(key)`).

import { ApiError, type SessionResponse, type SessionUser } from './types.ts';
import { createClient, type RegisterInput } from './api.ts';
import { accounts } from './accounts.svelte.ts';
import { books } from './books.svelte.ts';
import { normalizeServerUrl } from './serverurl.ts';
import { SERVER_LOCKED, serverAllowed } from './fixed-server.ts';
import { fmt } from './i18n/core.svelte.ts';
import t from './i18n/catalog/auth.ts';
import te from './i18n/catalog/errors.ts';
import { errorMessage, lockedMessage as lockedMsg } from './error-message.ts';
import type { ServerInfo } from './types.ts';

export interface SignInInput {
  serverUrl: string;
  username: string;
  password: string;
  remember: boolean;
  publicKey?: string | null;
}

export interface SignUpInput extends RegisterInput {
  serverUrl: string;
  remember: boolean;
  publicKey?: string | null;
}

export type ProbeResult =
  | { ok: true; serverUrl: string; info: ServerInfo | null; duplicateOf: string | null; warning: string | null }
  /** `admin`: what only whoever runs the server can act on. */
  | { ok: false; error: string; admin?: string };

class AuthStore {
  initialising = $state(true);
  lastError = $state<string | null>(null);
  /** An SSO return that still needs the local password or a factor
   *  (`#sso_pending`, SPEC-ENTERPRISE §9.3 step 5): the login view asks. */
  ssoPending = $state<{ code: string; need: 'link' | 'mfa'; serverUrl: string; methods?: string[]; provider?: string } | null>(null);

  /** User of the active book's account (null when signed out). */
  user = $derived.by<SessionUser | null>(() => {
    const k = books.activeAccountKey();
    return k ? accounts.user(k) : null;
  });

  /** True once at least one account exists on this device. Accounts
   *  that need a new sign-in still count: their books stay listed with
   *  "Precisa entrar". */
  authenticated = $derived(accounts.list.length > 0);

  /** Active book's account key. */
  get accountKey(): string | null {
    return books.activeAccountKey();
  }

  /** REST 401 / editor auth failure on `key` (default: active account).
   *  Only that account is affected. */
  handleSessionLost(key: string | null = this.accountKey): void {
    if (!key) return;
    accounts.markNeedsLogin(key, t.reason.sessionExpired);
    this.lastError = te.code.session_expired;
  }

  /**
   * "Adicionar servidor" step 2 (§5): normalise the URL, refuse mixed
   * content, read GET /api/info and detect a server already registered
   * under another URL (same public_key). Old servers without /api/info
   * are accepted (404) — they just lack the feed.
   */
  async probeServer(input: string): Promise<ProbeResult> {
    let serverUrl: string;
    try {
      serverUrl = normalizeServerUrl(input);
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
    if (SERVER_LOCKED && !serverAllowed(serverUrl)) return { ok: false, error: describeError(new ApiError(0, { error: 'other_server' })) };
    const pageOrigin = typeof location !== 'undefined' ? location.origin : '';
    if (pageOrigin.startsWith('https:') && serverUrl.startsWith('http:')) {
      return {
        ok: false,
        error: t.probe.mixedContent,
      };
    }
    try {
      const info = await accounts.anonymous(serverUrl).info();
      const dup = accounts.findByPublicKey(info?.public_key, serverUrl);
      return {
        ok: true,
        serverUrl: dup ? dup.server_url : serverUrl,
        info,
        duplicateOf: dup ? dup.server_url : null,
        warning: dup
          ? fmt(t.probe.duplicate, { url: dup.server_url })
          : null,
      };
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) {
        return { ok: true, serverUrl, info: null, duplicateOf: null, warning: null };
      }
      if (e instanceof ApiError && e.status === 0) {
        const origin = pageOrigin || t.probe.thisPage;
        return {
          ok: false,
          error: t.probe.unreachable,
          admin: fmt(t.probe.unreachableAdmin, { origin }),
        };
      }
      return { ok: false, error: describeError(e) };
    }
  }

  async signIn(input: SignInInput): Promise<string> {
    this.lastError = null;
    try {
      const serverUrl = normalizeServerUrl(input.serverUrl);
      const sess = await accounts.anonymous(serverUrl).login(input.username, input.password);
      return await this.acceptSession(serverUrl, sess, input.remember, input.publicKey);
    } catch (e) {
      // A second factor is a step, not an error (SPEC-ENTERPRISE §13.3):
      // the login view asks for it (lib/auth-second.ts).
      if (!(e instanceof ApiError && e.code === 'mfa_required')) this.lastError = describeError(e);
      throw e;
    }
  }

  async signUp(input: SignUpInput): Promise<string> {
    this.lastError = null;
    try {
      const { serverUrl: raw, remember, publicKey, ...body } = input;
      const serverUrl = normalizeServerUrl(raw);
      const sess = await accounts.anonymous(serverUrl).register(body);
      return await this.acceptSession(serverUrl, sess, remember, publicKey);
    } catch (e) {
      this.lastError = describeError(e);
      throw e;
    }
  }

  /** New account through an invite link; returns the joined vault id. */
  async signUpViaInvite(
    inviteToken: string,
    input: SignUpInput,
  ): Promise<{ vaultID: string; accountKey: string }> {
    this.lastError = null;
    try {
      const { serverUrl: raw, remember, publicKey, ...body } = input;
      const serverUrl = normalizeServerUrl(raw);
      const resp = await accounts.anonymous(serverUrl).acceptInviteWithSignup(inviteToken, body);
      // One-off call with the fresh token before the account exists.
      const me = await fetchMe(serverUrl, resp.token);
      const key = await this.acceptSession(
        serverUrl,
        { token: resp.token, expires_at: resp.expires_at, user: me },
        remember,
        publicKey,
      );
      return { vaultID: resp.vault.id, accountKey: key };
    } catch (e) {
      this.lastError = inviteError(e);
      throw e;
    }
  }

  /** Accept an invite as an existing account (default: active). */
  async acceptInvite(inviteToken: string, key: string | null = this.accountKey): Promise<{ vaultID: string }> {
    this.lastError = null;
    try {
      if (!key) throw new ApiError(0, { error: 'no_account', detail: te.code.sign_in_first });
      const resp = await accounts.client(key).acceptInviteAsCurrentUser(inviteToken);
      await books.refreshAccount(key);
      return { vaultID: resp.vault.id };
    } catch (e) {
      this.lastError = inviteError(e);
      throw e;
    }
  }

  /** "Sair de @user neste navegador" for one account (default: active). Its
   *  books leave the list too. */
  async signOut(key: string | null = this.accountKey): Promise<void> {
    if (!key) return;
    await accounts.signOut(key);
  }

  /** A session obtained by another flow (SSO handoff, second factor;
   *  lib/auth-second.ts) becomes an account like a password login. */
  adoptSession(serverUrl: string, sess: SessionResponse, remember: boolean, publicKey?: string | null): Promise<string> {
    return this.acceptSession(serverUrl, sess, remember, publicKey);
  }

  private async acceptSession(
    serverUrl: string,
    sess: SessionResponse,
    remember: boolean,
    publicKey?: string | null,
  ): Promise<string> {
    const acct = await accounts.add(
      {
        server_url: serverUrl,
        username: sess.user.username,
        user_id: sess.user.id,
        display_name: sess.user.display_name,
        added_at: new Date().toISOString(),
        expires_at: sess.expires_at ?? null,
        remember,
        public_key: publicKey ?? null,
      },
      sess.token,
    );
    await books.refreshAccount(acct.key, true);
    if (!books.active) {
      const first = books.ordered.find((b) => books.accountKeyOf(b) === acct.key);
      if (first) books.setActive(first.id);
    }
    return acct.key;
  }
}

function fetchMe(serverUrl: string, token: string): Promise<SessionUser> {
  return createClient(serverUrl, () => token).me();
}

/** 423 account_locked: "Conta bloqueada — tente de novo em N min" (lib/error-message.ts). */
export function lockedMessage(retryAfterSeconds: number | undefined): string {
  return lockedMsg(retryAfterSeconds);
}

/** An invite the server does not know: 404. */
function inviteError(e: unknown): string {
  return e instanceof ApiError && e.status === 404 ? te.code.invite_gone : describeError(e);
}

/** One line for the user: server codes map to localized copy (lib/error-message.ts). */
export function describeError(err: unknown): string {
  return errorMessage(err);
}

export const auth = new AuthStore();
