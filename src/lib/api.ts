// v2 API client, one instance per account (SPEC-LIVROS W1).
//
// There is no global API_URL or global token any more. Every request
// runs through an `ApiClient` bound to exactly one account context:
// (server URL, token getter, account-scoped callbacks). A 401 on
// account A only notifies account A's handler — it can never drop the
// session of account B.
//
// The module-level helpers (`listNotes(vaultID, …)` etc.) are kept so
// stores and tests do not change shape. They do NOT use a "current
// token": vault-scoped calls are routed by vault id to the client of
// the account the book is bound to (the books registry guarantees at
// most one bound book per vault_id, §2.4). Account-level calls
// (listVaults, createVault, me, …) use the active book's account
// unless an explicit account key is passed. Routing is installed by
// the session layer via `setClientResolver`.
//
// Every non-2xx response is decoded as a ServerError and thrown as an
// ApiError. Callers `try/catch` and read `err.code` / `err.capability`.

import {
  ApiError,
  type Vault,
  type SessionResponse,
  type SessionUser,
  type NoteSummary,
  type NoteContent,
  type NoteFileKind,
  type NoteSnapshot,
  type NoteStateVector,
  type RemoteRole,
  type RemoteMember,
  type ServerError,
  type InviteAcceptSignupResponse,
  type InviteAcceptExistingResponse,
  type Invite,
  type InviteCreated,
  type Federation,
  type FederationInvite,
  type PublishPolicy,
  type FederationJoinResponse,
  type FederatedMember,
  type ServerInfo,
  type ChangesResponse,
} from './types.ts';
import type { WsTicket } from './ws-ticket.ts';
import { ulid, type OpCallWire, type OpsRequestBody, type OpsResponse } from './ops-wire.ts';
import te from './i18n/catalog/errors.ts';
import { saving } from './unsaved.ts';
import { serverAllowed } from './fixed-server.ts';

export type { OpCallWire, OpsRequestBody, OpsResponse } from './ops-wire.ts';

/** Optional default/first server, baked at build time. Only used to
 *  prefill the "add server" form — never as an implicit target. */
export const DEFAULT_SERVER_URL: string | null =
  (import.meta.env.VITE_LUMI_SERVER_URL as string | undefined) || null;

/** True when an error means "the session is no longer valid". */
export function isAuthFailure(err: unknown): boolean {
  return (
    err instanceof ApiError &&
    (err.status === 401 || err.code === 'token_expired' || err.code === 'unauthorized')
  );
}

/** Network-level failure (DNS, offline, CORS, mixed content): fetch
 *  rejected before any HTTP status was available. */
export function isNetworkError(err: unknown): boolean {
  return err instanceof ApiError && err.status === 0 && err.code === 'network_error';
}

/** REST health classification fed into the sync-state reducer
 *  (restHealth, SPEC-LIVROS §4.2). */
export type RestOutcome = 'ok' | 'network' | 'auth' | 'server' | 'parse';

export interface AccountContext {
  /** Normalised server URL (lib/serverurl.ts). */
  serverUrl: string;
  /** Current token for this account (null = anonymous only). */
  getToken: () => string | null;
  /** Called when a request that carried the account's *current* token
   *  answered 401/token_expired. Never called for anonymous calls or
   *  for a late 401 of a token that was already rotated away. */
  onUnauthorized?: (err: ApiError) => void;
  /** Outcome of every token-bearing request (restHealth). */
  onOutcome?: (outcome: RestOutcome, err?: ApiError) => void;
  /** Injectable fetch (tests). Defaults to globalThis.fetch. */
  fetch?: typeof fetch;
}

/** A saved note goes straight into the list, which needs its id and path.
 *  lumi-server always sends both; a 2xx without them (a proxy's own page,
 *  say) is an error the caller shows, not a broken list. */
function asNote(n: NoteSummary | null | undefined): NoteSummary {
  if (typeof n?.id !== 'string' || typeof n.path !== 'string') throw new ApiError(200, { error: 'invalid_json', detail: te.code.invalid_json });
  return n;
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface RequestOpts {
  method?: Method;
  body?: unknown;
  signal?: AbortSignal;
  /** Skip the token header (public endpoints: login, invite accept,
   *  /api/info). */
  anonymous?: boolean;
  /** The answer started, and again for each part of its body. */
  onBytes?: () => void;
}

/** The `client` kind this app declares at sign-in (SPEC-OPS §10.5). */
export const CLIENT_KIND = 'web';

export interface RegisterInput {
  username: string;
  password: string;
  display_name: string;
  consent?: {
    tos_version: string;
    privacy_version: string;
    accepted_at: string;
  };
}

export interface CreateVaultInput {
  name: string;
  // Optional. Server auto-generates from name when omitted.
  slug?: string;
}

export interface CreateRoleInput {
  name: string;
  capabilities: string[];
}

export interface UpdateRoleInput {
  name?: string;
  capabilities?: string[];
}

export interface CreateInviteInput {
  role_id: string;
  max_uses: number;
  expires_at: string; // ISO 8601
  email_hint?: string;
}

export interface CreateFederationInviteInput {
  // Pin the invite to one follower server's URL (optional).
  server_url_hint?: string;
  // ISO 8601. Omitted = server default / no expiry.
  expires_at?: string;
  /** "mirror": a read-only one-way mirror (default: two-way replica). */
  mode?: 'replica' | 'mirror';
  /** M3: publish consent (mirror invites only; needs vault.manage too). */
  publish?: PublishPolicy;
  sever_policy?: 'keep' | 'purge';
}

export interface JoinFederationInput {
  home_url: string;
  token: string;
  // Operator-declared data-residency jurisdiction — shown to the
  // vault owner on the home server (LGPD residency notice).
  jurisdiction?: string;
}

export interface ListNotesOpts {
  limit?: number;
  offset?: number;
  signal?: AbortSignal;
}

export interface CreateNoteInput {
  title: string;
  body?: string;
  tags?: string[];
  /** `canvas` creates `<slug>.canvas` (empty body → empty canvas). */
  kind?: NoteFileKind;
  /** Extra frontmatter the server allow-lists on create: today only
   *  `kanban-plugin: board|basic` (a new Kanban board). */
  frontmatter?: { 'kanban-plugin': 'board' | 'basic' };
}

export interface UpdateNoteInput {
  title?: string;
  body?: string;
  path?: string;
  tags?: string[];
  /** M3: set/remove `publish: true` in the frontmatter (not canvases). */
  publish?: boolean;
}

const enc = encodeURIComponent;

/** One binary file of a book (attachments contract v1). */
export interface BookFile {
  path: string;
  size: number;
  mime: string;
  sha256: string;
  updated_at: string;
}

export class ApiClient {
  readonly ctx: AccountContext;

  constructor(ctx: AccountContext) {
    this.ctx = ctx;
  }

  get serverUrl(): string {
    return this.ctx.serverUrl;
  }

  /** The one place that turns a path into an address: a fixed-server build
   *  never sends anything to another server (LUMI-365). */
  private url(path: string): string {
    if (!serverAllowed(this.ctx.serverUrl)) throw new ApiError(0, { error: 'other_server' });
    return this.ctx.serverUrl + path;
  }

  request<T>(path: string, opts: RequestOpts = {}): Promise<T> {
    const p = this.send<T>(path, opts);
    // A reload waits for the writes on their way (lib/reload-offer.ts).
    return (opts.method ?? 'GET') === 'GET' ? p : saving(p);
  }

  /** `request`, given up after SESSION_MS of silence: no answer, ever. */
  private ask<T>(path: string, opts: RequestOpts = {}): Promise<T> {
    return whileItArrives((signal, onBytes) => this.request<T>(path, { ...opts, signal, onBytes }), Infinity, opts.signal, SESSION_MS);
  }

  private async send<T>(path: string, opts: RequestOpts): Promise<T> {
    const url = this.url(path);
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const sentToken = !opts.anonymous ? this.ctx.getToken() : null;
    if (sentToken) headers['X-Lumi-Token'] = sentToken;
    const doFetch = this.ctx.fetch ?? globalThis.fetch.bind(globalThis);
    const report = (o: RestOutcome, e?: ApiError) => {
      if (opts.anonymous) return;
      try {
        this.ctx.onOutcome?.(o, e);
      } catch {
        // health reporting must never mask the result
      }
    };

    let res: Response;
    try {
      res = await doFetch(url, {
        method: opts.method ?? 'GET',
        headers,
        body: opts.body != null ? JSON.stringify(opts.body) : undefined,
        signal: opts.signal,
        // Tokens travel in a header only; never send ambient cookies
        // to user-added servers.
        credentials: 'omit',
      });
    } catch (e) {
      if (isAbortError(e)) throw e;
      const err = new ApiError(0, {
        error: 'network_error',
        detail: e instanceof Error ? e.message : 'network error',
      });
      report('network', err);
      throw err;
    }

    opts.onBytes?.();
    if (res.status === 204) {
      report('ok');
      return undefined as T;
    }

    // Try to parse JSON in all cases — error responses use the same
    // envelope shape — but tolerate empty bodies.
    let payload: unknown = null;
    let malformed = false;
    const ct = res.headers.get('content-type') ?? '';
    if (ct.includes('application/json')) {
      let text: string | null = null;
      if (opts.onBytes && res.body) {
        try {
          text = await readText(res.body, opts.onBytes);
        } catch (e) {
          if (isAbortError(e)) throw e;
          const err = new ApiError(0, { error: 'network_error', detail: e instanceof Error ? e.message : 'network error' });
          report('network', err);
          throw err;
        }
      }
      try {
        payload = text == null ? await res.json() : JSON.parse(text);
      } catch {
        malformed = true;
      }
    }

    if (!res.ok) {
      const errBody: ServerError =
        (payload as ServerError | null) ?? { error: 'unknown', detail: res.statusText };
      const err = new ApiError(res.status, errBody);
      const wait = res.headers.get('Retry-After');
      if (err.retryAfter == null && wait && /^\d+$/.test(wait)) err.retryAfter = Number(wait);
      if (isAuthFailure(err)) {
        report('auth', err);
        // Only react to auth failures of requests that actually carried
        // this account's token — and only if that token is still the
        // current one (a late 401 for a rotated token must not log the
        // fresh session out).
        if (!opts.anonymous && sentToken != null && sentToken === this.ctx.getToken()) {
          try {
            this.ctx.onUnauthorized?.(err);
          } catch {
            // handler failures must not mask the original error
          }
        }
      } else if (res.status >= 500) {
        report('server', err);
      } else {
        // 4xx other than auth: a request-level problem, not ill health.
        report('ok');
      }
      throw err;
    }
    if (malformed) {
      const err = new ApiError(res.status, { error: 'invalid_json', detail: te.code.invalid_json });
      report('parse', err);
      throw err;
    }
    report('ok');
    return payload as T;
  }

  // ---- server ------------------------------------------------------------

  /** Public server descriptor (SPEC-LIVROS §3.5). Old servers 404. */
  info(signal?: AbortSignal): Promise<ServerInfo> {
    return this.request<ServerInfo>('/api/info', { anonymous: true, signal });
  }

  // ---- auth --------------------------------------------------------------

  // Sign-ins declare the client kind (SPEC-OPS §10.5): the server stores
  // it on the session and derives the op origin (`op:web`) from it.
  // Servers before the ops layer ignore the field.
  login(username: string, password: string): Promise<SessionResponse> {
    return this.request<SessionResponse>('/api/auth/login', {
      method: 'POST',
      body: { username, password, client: CLIENT_KIND },
      anonymous: true,
    });
  }

  register(input: RegisterInput): Promise<SessionResponse> {
    return this.request<SessionResponse>('/api/auth/register', {
      method: 'POST',
      body: { ...input, client: CLIENT_KIND },
      anonymous: true,
    });
  }

  async logout(): Promise<void> {
    await this.request<void>('/api/auth/logout', { method: 'POST' });
  }

  // Accept an invite as a brand-new user. The response does NOT include
  // the SessionUser — callers fetch /me to populate it.
  acceptInviteWithSignup(token: string, signup: RegisterInput): Promise<InviteAcceptSignupResponse> {
    return this.request<InviteAcceptSignupResponse>(`/api/invites/${enc(token)}/accept`, {
      method: 'POST',
      body: signup,
      anonymous: true,
    });
  }

  // Accept an invite as this account. Session is unchanged.
  acceptInviteAsCurrentUser(token: string): Promise<InviteAcceptExistingResponse> {
    return this.request<InviteAcceptExistingResponse>(`/api/invites/${enc(token)}/accept`, {
      method: 'POST',
    });
  }

  me(signal?: AbortSignal): Promise<SessionUser> {
    return this.ask<SessionUser>('/api/users/me', { signal });
  }

  // ---- vaults ------------------------------------------------------------

  async listVaults(): Promise<Vault[]> {
    const out = await this.request<{ vaults: Vault[] }>('/api/vaults');
    // Without a list it is not an answer: no list is not an empty list.
    if (!Array.isArray(out?.vaults)) throw new ApiError(200, { error: 'invalid_json', detail: te.code.invalid_json });
    return out.vaults;
  }

  getVault(id: string): Promise<Vault> {
    return this.request<Vault>(`/api/vaults/${id}`);
  }

  createVault(input: CreateVaultInput): Promise<Vault> {
    return this.request<Vault>('/api/vaults', { method: 'POST', body: input });
  }

  /** Rename for everyone (SPEC-LIVROS §2.3, needs vault.manage). */
  renameVault(id: string, name: string): Promise<Vault> {
    return this.request<Vault>(`/api/vaults/${id}`, { method: 'PATCH', body: { name } });
  }

  /** Incremental note changes (SPEC-LIVROS §3.5). 410 resync_required
   *  below the tombstone floor. */
  getChanges(id: string, after: number, limit = 500, signal?: AbortSignal): Promise<ChangesResponse> {
    return this.request<ChangesResponse>(
      `/api/vaults/${id}/changes?after=${after}&limit=${limit}`,
      { signal },
    );
  }

  transferOwnership(vaultID: string, userID: string, signal?: AbortSignal): Promise<Vault> {
    return this.request<Vault>(`/api/vaults/${vaultID}/transfer-ownership`, {
      method: 'POST',
      body: { user_id: userID },
      signal,
    });
  }

  copyVault(vaultID: string, recipientUsername: string): Promise<Vault> {
    return this.request<Vault>(`/api/vaults/${vaultID}/copies`, {
      method: 'POST',
      body: { recipient_username: recipientUsername },
    });
  }

  async listVaultRoles(vaultID: string): Promise<RemoteRole[]> {
    const out = await this.request<{ roles: RemoteRole[] }>(`/api/vaults/${vaultID}/roles`);
    return out?.roles ?? [];
  }

  createRole(vaultID: string, input: CreateRoleInput, signal?: AbortSignal): Promise<RemoteRole> {
    return this.request<RemoteRole>(`/api/vaults/${vaultID}/roles`, { method: 'POST', signal, body: input });
  }

  updateRole(vaultID: string, roleID: string, input: UpdateRoleInput, signal?: AbortSignal): Promise<RemoteRole> {
    return this.request<RemoteRole>(`/api/vaults/${vaultID}/roles/${enc(roleID)}`, {
      method: 'PATCH', signal,
      body: input,
    });
  }

  async deleteRole(vaultID: string, roleID: string, signal?: AbortSignal): Promise<void> {
    await this.request<void>(`/api/vaults/${vaultID}/roles/${enc(roleID)}`, { method: 'DELETE', signal });
  }

  async listVaultMembers(vaultID: string): Promise<RemoteMember[]> {
    const out = await this.request<{ members: RemoteMember[] }>(`/api/vaults/${vaultID}/members`);
    return out?.members ?? [];
  }

  async updateMemberRole(vaultID: string, userID: string, roleID: string, signal?: AbortSignal): Promise<void> {
    await this.request<void>(`/api/vaults/${vaultID}/members/${userID}`, {
      method: 'PATCH',
      body: { role_id: roleID },
      signal,
    });
  }

  async removeMember(vaultID: string, userID: string, signal?: AbortSignal): Promise<void> {
    await this.request<void>(`/api/vaults/${vaultID}/members/${userID}`, { method: 'DELETE', signal });
  }

  // ---- invites (vault-scoped management) ----------------------------------

  async listVaultInvites(vaultID: string): Promise<Invite[]> {
    const out = await this.request<{ invites: Invite[] }>(`/api/vaults/${vaultID}/invites`);
    return out?.invites ?? [];
  }

  createInvite(vaultID: string, input: CreateInviteInput, signal?: AbortSignal): Promise<InviteCreated> {
    return this.request<InviteCreated>(`/api/vaults/${vaultID}/invites`, { method: 'POST', signal, body: input });
  }

  async revokeInvite(vaultID: string, token: string, signal?: AbortSignal): Promise<void> {
    await this.request<void>(`/api/vaults/${vaultID}/invites/${enc(token)}`, { method: 'DELETE', signal });
  }

  // ---- federation ----------------------------------------------------------

  createFederationInvite(vaultID: string, input: CreateFederationInviteInput, signal?: AbortSignal): Promise<FederationInvite> {
    return this.request<FederationInvite>(`/api/vaults/${vaultID}/federation-invites`, {
      method: 'POST', signal,
      body: input,
    });
  }

  async listFederationInvites(vaultID: string): Promise<FederationInvite[]> {
    const out = await this.request<{ invites: FederationInvite[] }>(
      `/api/vaults/${vaultID}/federation-invites`,
    );
    return out?.invites ?? [];
  }

  async revokeFederationInvite(vaultID: string, token: string, signal?: AbortSignal): Promise<void> {
    await this.request<void>(`/api/vaults/${vaultID}/federation-invites/${enc(token)}`, {
      method: 'DELETE',
      signal,
    });
  }

  async listFederations(vaultID: string): Promise<Federation[]> {
    const out = await this.request<{ federations: Federation[] }>(`/api/vaults/${vaultID}/federations`);
    return out?.federations ?? [];
  }

  // 409 {"error":"conflict"} when already revoked. The peer keeps its
  // copy of the data — the UI must say so.
  async revokeFederation(vaultID: string, federationID: string, signal?: AbortSignal): Promise<void> {
    await this.request<void>(`/api/vaults/${vaultID}/federations/${enc(federationID)}`, {
      method: 'DELETE',
      signal,
    });
  }

  joinFederation(input: JoinFederationInput): Promise<FederationJoinResponse> {
    return this.request<FederationJoinResponse>('/api/federation/join', { method: 'POST', body: input });
  }

  async listFederatedMembers(vaultID: string): Promise<FederatedMember[]> {
    const out = await this.request<{ federated_members: FederatedMember[] }>(
      `/api/vaults/${vaultID}/federated-members`,
    );
    return out?.federated_members ?? [];
  }

  addFederatedMember(vaultID: string, memberKey: string, roleID: string): Promise<FederatedMember> {
    return this.request<FederatedMember>(`/api/vaults/${vaultID}/federated-members`, {
      method: 'POST',
      body: { member_key: memberKey, role_id: roleID },
    });
  }

  async updateFederatedMemberRole(vaultID: string, memberKey: string, roleID: string, signal?: AbortSignal): Promise<void> {
    await this.request<void>(`/api/vaults/${vaultID}/federated-members`, {
      method: 'PATCH',
      body: { member_key: memberKey, role_id: roleID },
      signal,
    });
  }

  async removeFederatedMember(vaultID: string, memberKey: string, signal?: AbortSignal): Promise<void> {
    await this.request<void>(`/api/vaults/${vaultID}/federated-members`, {
      method: 'DELETE',
      body: { member_key: memberKey },
      signal,
    });
  }

  // ---- notes -----------------------------------------------------------------

  /** One page. A page after the first that fails on the network is asked for
   *  again by itself: the ones already read are not read twice. */
  async listNotes(
    vaultID: string,
    opts: ListNotesOpts = {},
  ): Promise<{ notes: NoteSummary[]; limit: number; offset: number }> {
    const qs = new URLSearchParams();
    if (opts.limit != null) qs.set('limit', String(opts.limit));
    if (opts.offset != null) qs.set('offset', String(opts.offset));
    const q = qs.toString();
    type Page = { notes: NoteSummary[]; limit: number; offset: number };
    const end = Date.now() + PAGE_MS;
    for (let tries = 1; ; tries++) {
      try {
        return await whileItArrives((signal, onBytes) => this.request<Page>(`/api/vaults/${vaultID}/notes${q ? '?' + q : ''}`, { signal, onBytes }), end, opts.signal);
      } catch (e) {
        if (!opts.offset || tries >= PAGE_TRIES || !isNetworkError(e) || Date.now() >= end || opts.signal?.aborted) throw e;
      }
      await new Promise((r) => setTimeout(r, tries * 500));
      if (opts.signal?.aborted) throw new DOMException('aborted', 'AbortError');
    }
  }

  getNote(vaultID: string, noteID: string, signal?: AbortSignal): Promise<NoteSummary> {
    return this.ask(`/api/vaults/${vaultID}/notes/${enc(noteID)}`, { signal });
  }

  getNoteContent(vaultID: string, noteID: string, signal?: AbortSignal): Promise<NoteContent> {
    return this.request(`/api/vaults/${vaultID}/notes/${enc(noteID)}/content`, { signal });
  }

  async createNote(vaultID: string, input: CreateNoteInput): Promise<NoteSummary> {
    return asNote(await this.request(`/api/vaults/${vaultID}/notes`, { method: 'POST', body: input }));
  }

  async updateNote(vaultID: string, noteID: string, input: UpdateNoteInput): Promise<NoteSummary> {
    return asNote(await this.request(`/api/vaults/${vaultID}/notes/${enc(noteID)}`, { method: 'PATCH', body: input }));
  }

  async deleteNote(vaultID: string, noteID: string): Promise<void> {
    await this.request<void>(`/api/vaults/${vaultID}/notes/${enc(noteID)}`, { method: 'DELETE' });
  }

  /** Single-use, 30 s ticket for the note sync WebSocket (wave 3).
   *  Older servers answer 404 — callers fall back to `?token=`. */
  /** `mode: 'read'` mints a read-only ticket (needs note.read only):
   *  the socket receives updates and must never send any. */
  createNoteWsTicket(vaultID: string, noteID: string, mode?: 'read'): Promise<WsTicket> {
    return this.ask(`/api/vaults/${vaultID}/notes/${enc(noteID)}/ws-ticket`, mode ? { method: 'POST', body: { mode } } : { method: 'POST' });
  }

  getNoteSnapshot(vaultID: string, noteID: string): Promise<NoteSnapshot> {
    return this.ask(`/api/vaults/${vaultID}/notes/${enc(noteID)}/snapshot`);
  }

  /** Whether this server has GET …/state-vector (null = not probed). */
  stateVectorSupported: boolean | null = null;

  /**
   * `{crdt_epoch, state_vector}` without the document (ack confirmation,
   * lineage). Servers without the route answer 404/405/501: fall back
   * to /snapshot (mapped to the same shape) and remember that, so later
   * calls go straight to /snapshot. A 404 is ambiguous (old server vs.
   * note gone): the fallback settles it — a /snapshot 404 propagates as
   * "note gone" and does NOT mark the route unsupported.
   */
  async getNoteStateVector(vaultID: string, noteID: string): Promise<NoteStateVector> {
    if (this.stateVectorSupported !== false) {
      try {
        const r = await this.ask<NoteStateVector>(`/api/vaults/${vaultID}/notes/${enc(noteID)}/state-vector`);
        this.stateVectorSupported = true;
        return r;
      } catch (e) {
        const routeMissing =
          e instanceof ApiError && (e.status === 405 || e.status === 501 || (e.status === 404 && this.stateVectorSupported !== true));
        if (!routeMissing) throw e;
      }
    }
    const snap = await this.getNoteSnapshot(vaultID, noteID);
    this.stateVectorSupported = false;
    return { id: snap.id, crdt_epoch: snap.crdt_epoch ?? null, state_vector: snap.vector_clock };
  }

  applyNoteDiff(vaultID: string, noteID: string, text: string, baseClock?: string): Promise<NoteSnapshot> {
    return this.request(`/api/vaults/${vaultID}/notes/${enc(noteID)}/diff`, {
      method: 'POST',
      body: { text, base_clock: baseClock, origin: 'web' },
    });
  }

  // ---- operations executor (SPEC-OPS §10, §12) ------------------------------

  /**
   * `POST /api/vaults/:vault/ops`: run registry ops headless (no live
   * session holds the note). The idempotency key names ONE user action:
   * a network failure or a 502/503/504 is retried with the same key, so
   * the server applies the action at most once (§10.4; a replay answers
   * the stored response). A whole-request failure throws the ApiError
   * of the flat envelope (`code`, `messagePt`, `body.results`); a 207 is
   * returned with `partial: true` and per-op `error`s.
   */
  async ops(vaultID: string, body: OpsRequestBody, opts: { signal?: AbortSignal; retries?: number; backoffMs?: number } = {}): Promise<OpsResponse> {
    let sent = 0;
    const res = await this.retrying(
      () => (sent++, this.request<Omit<OpsResponse, 'partial'>>(`/api/vaults/${vaultID}/ops`, { method: 'POST', body, signal: opts.signal })),
      opts,
    );
    const results = res?.results ?? [];
    return { ...res, results, partial: results.some((r) => !r.ok) && results.some((r) => r.ok), ...(sent > 1 && { replay: true }) };
  }

  /** `POST /api/changesets/:id/revert` (§12): undo a headless write. A
   *  drifted note answers per note (`partial`) or 409 stale_address. */
  async revertChangeset(changesetID: string, opts: { signal?: AbortSignal; retries?: number; backoffMs?: number } = {}): Promise<OpsResponse> {
    const res = await this.retrying(
      () => this.request<Omit<OpsResponse, 'partial'>>(`/api/changesets/${enc(changesetID)}/revert`, { method: 'POST', signal: opts.signal }),
      opts,
    );
    const results = res?.results ?? [];
    // One per note at least, or it is not lumi's (a proxy's page is a 200 too).
    if (!results.length) throw new ApiError(200, { error: 'invalid_json', detail: te.code.invalid_json });
    return { ...res, results, partial: results.some((r) => !r.ok) && results.some((r) => r.ok) };
  }

  // ---- attachments (binary files in the book, outside the CRDT) ----------

  /**
   * A raw authenticated request (binary bodies / responses). Same token
   * header and auth-failure handling as `request`, but the Response is
   * returned as is for any status; only network failures throw.
   */
  async raw(path: string, init: { method?: Method; headers?: Record<string, string>; body?: BodyInit; signal?: AbortSignal } = {}): Promise<Response> {
    const url = this.url(path);
    const headers: Record<string, string> = { ...(init.headers ?? {}) };
    const sentToken = this.ctx.getToken();
    if (sentToken) headers['X-Lumi-Token'] = sentToken;
    const doFetch = this.ctx.fetch ?? globalThis.fetch.bind(globalThis);
    let res: Response;
    try {
      res = await doFetch(url, { method: init.method ?? 'GET', headers, body: init.body, signal: init.signal, credentials: 'omit' });
    } catch (e) {
      if (isAbortError(e)) throw e;
      throw new ApiError(0, { error: 'network_error', detail: e instanceof Error ? e.message : 'network error' });
    }
    if (res.status === 401 && sentToken != null && sentToken === this.ctx.getToken()) {
      const err = new ApiError(401, { error: 'unauthorized', detail: res.statusText });
      if (isAuthFailure(err)) {
        try {
          this.ctx.onUnauthorized?.(err);
        } catch {
          // never mask the response
        }
      }
    }
    return res;
  }

  /** Retries a request on network errors and 502/503/504 (same body, so
   *  the same idempotency key). What follows one of those is a `replay`. */
  private async retrying<T>(run: () => Promise<T>, opts: { signal?: AbortSignal; retries?: number; backoffMs?: number }): Promise<T> {
    const retries = opts.retries ?? 2;
    const backoff = opts.backoffMs ?? 400;
    for (let attempt = 0; ; attempt++) {
      try {
        return await run();
      } catch (e) {
        if (e instanceof ApiError && attempt) e.replay = true;
        const transient = e instanceof ApiError && (isNetworkError(e) || e.status === 502 || e.status === 503 || e.status === 504);
        if (!transient || attempt >= retries || opts.signal?.aborted) throw e;
        await new Promise((r) => setTimeout(r, backoff * 2 ** attempt));
      }
    }
  }
}

/** Build a client for one account. `getToken` is read on every request
 *  so token rotation (re-login) is transparent. */
export function createClient(
  serverUrl: string,
  getToken: () => string | null = () => null,
  extra: Omit<AccountContext, 'serverUrl' | 'getToken'> = {},
): ApiClient {
  return new ApiClient({ serverUrl, getToken, ...extra });
}

// ---- routing for the module-level helpers ------------------------------------

export interface ClientResolver {
  /** Client of the account the book for `vaultID` is bound to. */
  forVault(vaultID: string): ApiClient | null;
  /** Client of the active book's account (or the only account). */
  active(): ApiClient | null;
  /** Client of a specific account key (`server_url#username`). */
  forAccount(key: string): ApiClient | null;
}

let resolver: ClientResolver | null = null;

export function setClientResolver(r: ClientResolver | null): void {
  resolver = r;
}

function noAccount(): ApiError {
  return new ApiError(0, {
    error: 'no_account',
    detail: te.code.no_account,
  });
}

function vc(vaultID: string): ApiClient {
  const c = resolver?.forVault(vaultID) ?? null;
  if (!c) throw noAccount();
  return c;
}

function ac(accountKey?: string): ApiClient {
  const c = (accountKey ? resolver?.forAccount(accountKey) : resolver?.active()) ?? null;
  if (!c) throw noAccount();
  return c;
}

// Thin wrappers. `async` so routing failures surface as rejections,
// never synchronous throws.

export async function me(accountKey?: string): Promise<SessionUser> {
  return ac(accountKey).me();
}
export async function acceptInviteAsCurrentUser(token: string, accountKey?: string) {
  return ac(accountKey).acceptInviteAsCurrentUser(token);
}
export async function listVaults(accountKey?: string): Promise<Vault[]> {
  return ac(accountKey).listVaults();
}
export async function createVault(input: CreateVaultInput, accountKey?: string): Promise<Vault> {
  return ac(accountKey).createVault(input);
}
export async function joinFederation(input: JoinFederationInput, accountKey?: string) {
  return ac(accountKey).joinFederation(input);
}

export async function getVault(id: string) { return vc(id).getVault(id); }
export async function renameVault(id: string, name: string) { return vc(id).renameVault(id, name); }
export async function transferOwnership(v: string, u: string) { return answered((signal) => vc(v).transferOwnership(v, u, signal)); }
export async function copyVault(v: string, r: string) { return vc(v).copyVault(v, r); }
export async function listVaultRoles(v: string) { return vc(v).listVaultRoles(v); }
export async function createRole(v: string, i: CreateRoleInput) { return answered((signal) => vc(v).createRole(v, i, signal)); }
export async function updateRole(v: string, r: string, i: UpdateRoleInput) { return answered((signal) => vc(v).updateRole(v, r, i, signal)); }
export async function deleteRole(v: string, r: string) { return answered((signal) => vc(v).deleteRole(v, r, signal)); }
export async function listVaultMembers(v: string) { return vc(v).listVaultMembers(v); }
export async function updateMemberRole(v: string, u: string, r: string) { return answered((signal) => vc(v).updateMemberRole(v, u, r, signal)); }
export async function removeMember(v: string, u: string) { return answered((signal) => vc(v).removeMember(v, u, signal)); }
export async function listVaultInvites(v: string) { return vc(v).listVaultInvites(v); }
export async function createInvite(v: string, i: CreateInviteInput) { return answered((signal) => vc(v).createInvite(v, i, signal)); }
export async function revokeInvite(v: string, t: string) { return answered((signal) => vc(v).revokeInvite(v, t, signal)); }
export async function createFederationInvite(v: string, i: CreateFederationInviteInput) { return answered((signal) => vc(v).createFederationInvite(v, i, signal)); }
export async function listFederationInvites(v: string) { return vc(v).listFederationInvites(v); }
export async function revokeFederationInvite(v: string, t: string) { return answered((signal) => vc(v).revokeFederationInvite(v, t, signal)); }
export async function listFederations(v: string) { return vc(v).listFederations(v); }
export async function revokeFederation(v: string, f: string) { return answered((signal) => vc(v).revokeFederation(v, f, signal)); }
export async function listFederatedMembers(v: string) { return vc(v).listFederatedMembers(v); }
export async function addFederatedMember(v: string, m: string, r: string) { return vc(v).addFederatedMember(v, m, r); }
export async function updateFederatedMemberRole(v: string, m: string, r: string) { return answered((signal) => vc(v).updateFederatedMemberRole(v, m, r, signal)); }
export async function removeFederatedMember(v: string, m: string) { return answered((signal) => vc(v).removeFederatedMember(v, m, signal)); }
export async function listNotes(v: string, o: ListNotesOpts = {}) { return vc(v).listNotes(v, o); }
export async function getChanges(v: string, after: number, limit?: number) { return vc(v).getChanges(v, after, limit); }
export async function getNote(v: string, n: string, s?: AbortSignal) { return vc(v).getNote(v, n, s); }
export async function getNoteContent(v: string, n: string, s?: AbortSignal) { return vc(v).getNoteContent(v, n, s); }
export async function createNote(v: string, i: CreateNoteInput) { return vc(v).createNote(v, i); }
export async function updateNote(v: string, n: string, i: UpdateNoteInput) { return vc(v).updateNote(v, n, i); }
export async function deleteNote(v: string, n: string) { return vc(v).deleteNote(v, n); }
export async function createNoteWsTicket(v: string, n: string, mode?: 'read') { return vc(v).createNoteWsTicket(v, n, mode); }
export async function getNoteSnapshot(v: string, n: string) { return vc(v).getNoteSnapshot(v, n); }
export async function getNoteStateVector(v: string, n: string) { return vc(v).getNoteStateVector(v, n); }
export async function applyNoteDiff(v: string, n: string, t: string, b?: string) { return vc(v).applyNoteDiff(v, n, t, b); }
/** The client of the account bound to book `v` (attachments: raw requests). */
export async function vaultClient(v: string): Promise<ApiClient> { return vc(v); }

/**
 * Runs registry ops headless on the vault's server (SPEC-OPS §10): ONE
 * user action, one fresh ULID idempotency key, reused by the retries.
 */
export async function ops(v: string, calls: OpCallWire[], o: { dryRun?: boolean; signal?: AbortSignal; key?: string; linkStyle?: 'markdown' | 'wiki' } = {}): Promise<OpsResponse> {
  const body: OpsRequestBody = { idempotency_key: o.key ?? ulid(), ops: calls };
  if (o.dryRun) body.dry_run = true;
  if (o.linkStyle) body.link_style = o.linkStyle;
  return vc(v).ops(v, body, { signal: o.signal });
}
/** Undoes a headless write (SPEC-OPS §12) on the vault's server. */
export async function revertChangeset(v: string, changesetID: string, o: { signal?: AbortSignal } = {}) { return vc(v).revertChangeset(changesetID, o); }

/** A request that hangs must not hold the others: no answer in time is "not
 *  now", like no connection. */
export const ANSWER_MS = 30_000;
export async function inTime<T>(run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), ANSWER_MS);
  try {
    return await run(stop.signal);
  } finally {
    clearTimeout(timer);
  }
}

/** `inTime` for a write a person waits for: without an answer nobody knows
 *  whether it was done, and that is what is said (`no_answer`), never that it
 *  was not. Who asks reads the list again. */
export async function answered<T>(run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  let late = false;
  try {
    return await inTime((signal) => {
      signal.addEventListener('abort', () => (late = true));
      return run(signal);
    });
  } catch (e) {
    throw late ? new ApiError(0, { error: 'no_answer' }) : e;
  }
}
export const isNoAnswer = (e: unknown): boolean => e instanceof ApiError && e.code === 'no_answer';

/** Times a list page after the first is asked for. */
export const PAGE_TRIES = 3;
/** The longest a page may take, all its tries together. */
export const PAGE_MS = 300_000;

async function readText(body: ReadableStream<Uint8Array>, onBytes: () => void): Promise<string> {
  const reader = body.getReader();
  const utf8 = new TextDecoder();
  let out = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return out + utf8.decode();
    onBytes();
    out += utf8.decode(value, { stream: true });
  }
}

/** What a live note asks for before it dials and while it is open. A connection
 *  that died in a sleep or a change of Wi-Fi would hold it for minutes. */
const SESSION_MS = 15_000;

/** A request is a network error once `quiet` ms pass without a byte of it
 *  (a slow one that still arrives is not), or at `end` whatever arrives: a
 *  caller's own abort (`outer`) stays an abort. */
async function whileItArrives<T>(run: (signal: AbortSignal, onBytes: () => void) => Promise<T>, end: number, outer?: AbortSignal, quiet = ANSWER_MS): Promise<T> {
  const stop = new AbortController();
  const cut = () => stop.abort();
  if (outer?.aborted) cut();
  outer?.addEventListener('abort', cut);
  let late = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const wait = () => {
    clearTimeout(timer);
    timer = setTimeout(() => ((late = true), cut()), Math.min(quiet, end - Date.now()));
  };
  wait();
  try {
    return await run(stop.signal, wait);
  } catch (e) {
    throw late ? new ApiError(0, { error: 'network_error', detail: 'timeout' }) : e;
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener('abort', cut);
  }
}

export function isAbortError(err: unknown): boolean {
  return (
    (typeof DOMException !== 'undefined' && err instanceof DOMException && err.name === 'AbortError') ||
    (err instanceof Error && err.name === 'AbortError')
  );
}
