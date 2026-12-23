// v2 wire types — kept in sync with the lumi-server v2 API surface.
//
// Reflects the JSON envelopes the server emits today; once we generate
// these from an OpenAPI spec (Phase 6 hardening) this file becomes the
// authoritative client view.

export interface SessionUser {
  id: string;
  username: string;
  display_name: string;
}

export interface SessionResponse {
  token: string;
  expires_at: string;
  user: SessionUser;
  /** "mfa_enrolment": an enrolment-only session (SPEC-ENTERPRISE §13.3). */
  restricted?: string;
}

// Provenance stamp on a vault created via "share a copy" (v3 Phase O).
// Records where the fork came from; absent on organically-created vaults.
export interface VaultCopiedFrom {
  vault_id: string;
  slug: string;
  copied_by: string;
  copied_at: string;
}

export interface Vault {
  id: string;
  slug: string;
  name: string;
  created_by: string;
  created_at: string;
  // v3 Phase O: every vault has exactly one owner. The owner always
  // holds an Admin-equivalent grant that members.manage can't remove.
  owner_user_id: string;
  // Present only on vaults forked via POST /copies.
  copied_from?: VaultCopiedFrom | null;
  // SPEC-LIVROS §3.5 — absent on servers that predate the feed.
  head?: number;
  role?: string;
  can_edit?: boolean;
  federation?: VaultFederationInfo | null;
  /** SPEC-ENTERPRISE §5.5: sent only once the server has an organization.
   *  `group` names the owning group of a `group` book. */
  kind?: 'standard' | 'personal' | 'group' | 'org' | string;
  group?: { id?: string; slug?: string; name?: string; kind?: string } | null;
  access?: VaultAccess | null;
}

/** GET /api/auth/sso/providers (SPEC-ENTERPRISE §9.1). */
export interface SsoProvider {
  id: string;
  slug: string;
  display_name: string;
  kind: 'oidc' | 'github' | string;
  /** `microsoft`, `google`, `github` or `generic` (provider-marks.ts); absent on older servers. */
  icon?: string;
}

/** A book grant (SPEC-ENTERPRISE §6.1, GET /api/vaults/:vault/grants). */
export interface BookGrant {
  id: string;
  subject_kind: 'group' | 'org' | 'remote_group' | string;
  subject_id: string | null;
  role_id: string;
  role: string;
  no_inherit: boolean;
  created_at: string;
  /** For group subjects; a guest sees "Outro grupo" for groups not theirs. */
  group?: { slug: string; name: string };
  /** Of an organization the book does not belong to: a masked group, or
   *  what a former organization left (§8.9). Sent only when true. */
  other_org?: boolean;
}

/** An organization group (GET /api/groups). */
export interface OrgGroup {
  id: string;
  slug: string;
  name: string;
  parent_id?: string | null;
  depth?: number;
  members?: number;
}

/** SPEC-ENTERPRISE §5.5 / §6.6: the effective access of the caller. */
export interface VaultAccess {
  level: 'admin' | 'edit' | 'comment' | 'read' | string;
  read_only: boolean;
  /** Sorted sources: owner, direct, group:<slug>, group-owner:<slug>, org. */
  via: string[];
  /** Ceilings that removed something: archived, read_only_book, mirror, agent. */
  ceilings: string[];
}

// SPEC-LIVROS §3.5: `federation` block on GET /api/vaults rows.
export interface VaultFederationInfo {
  /** `mirror`: a read-only one-way mirror on this server (M2). */
  role: 'home' | 'follower' | 'mirror' | null;
  home_url?: string | null;
  status?: string | null;
  /** This server's follower link: "replica" | "mirror" | null. */
  mode?: 'replica' | 'mirror' | null;
}

// GET /api/info (public). SPEC-LIVROS §3.5.
export interface ServerInfo {
  name?: string;
  version?: string;
  protocol?: number;
  public_key?: string;
  /** Effective signup policy: `open` | `invite-only` (absent on old servers). */
  registration?: string | boolean;
  /** Providers may be off the public list: POST /api/auth/sso/find finds them. */
  sso_find?: boolean;
}

/** A book file put / deleted (GET /changes `files`). */
export interface FileChange {
  kind: 'file';
  path: string;
  op: 'put' | 'delete';
  sha256?: string;
  size?: number;
  seq: number;
}

// GET /api/vaults/:vault/changes?after=N. SPEC-LIVROS §3.5.
export interface ChangesResponse {
  notes: Array<NoteSummary & { change_seq: number }>;
  /** `reason`/`new_id`: SPEC-ENTERPRISE §8.8 (absent on servers without
   *  restricted folders, which only delete). */
  deleted: Array<{ id: string; seq: number; reason?: 'deleted' | 'hidden' | 'rekeyed' | string; new_id?: string }>;
  /** Book files (attachments, ATTACHMENTS.md amendment 2). Absent on older servers. */
  files?: FileChange[];
  head: number;
  more: boolean;
}

// The server's invite-accept endpoints return a slimmer vault payload
// (just identity, no audit fields). Modelled separately so callers
// don't pretend the full Vault is available straight from the invite.
export interface InviteVaultSummary {
  id: string;
  slug: string;
  name: string;
}

// Anonymous-signup invite-accept response: a fresh session + the
// vault joined. The endpoint does NOT include a SessionUser, so the
// client must call /api/users/me to populate it.
export interface InviteAcceptSignupResponse {
  token: string;
  expires_at: string;
  vault: InviteVaultSummary;
}

// Authenticated invite-accept response: just the vault joined; the
// caller's session is unchanged.
export interface InviteAcceptExistingResponse {
  vault: InviteVaultSummary;
}

// Server's invite list shape — these are the admin-facing rows for
// managing existing invite links inside a vault. The token field is
// the raw invite token; build the link with the same URL pattern
// LoginView consumes (`/?invite=<token>`).
export interface Invite {
  token: string;
  vault_id: string;
  role_id: string;
  inviter_user_id: string;
  email_hint?: string;
  max_uses: number;
  use_count: number;
  expires_at: string;
  created_at: string;
  revoked_at?: string | null;
}

// Server's response when an invite is freshly created. Includes the
// pre-built URL so the UI doesn't have to guess the right origin.
export interface InviteCreated {
  token: string;
  url: string;
  expires_at: string;
  max_uses: number;
  use_count: number;
}

// ---- federation (v3 F-phases) ----------------------------------------------
//
// A vault's home server authors membership/control; other servers get
// invited and follow (SPEC-V3 "Federation"). These mirror the wire
// shapes of lumi-server main @ 82b0a1d.

// One row of GET /api/vaults/:vault/federation-invites — also the
// creation response. Unlike member invites the raw token is shown
// exactly once by the UI at creation time; the list rows still carry
// it because it doubles as the row identifier for DELETE.
export interface FederationInvite {
  mode?: 'replica' | 'mirror';
  publish?: PublishPolicy | null;
  sever_policy?: string;
  token: string;
  vault_id: string;
  server_url_hint?: string | null;
  expires_at?: string | null;
  created_at: string;
  used: boolean;
  revoked: boolean;
}

export type FederationRole = 'home' | 'follower';
export type FederationStatus = 'active' | 'revoked' | 'severed';

// One row of GET /api/vaults/:vault/federations. Visible to any
// member (LGPD notice — members must be able to see where their data
// replicates). `last_acked_seq` is the follower's replication
// watermark for the control-state doc; meaningful on home-role rows.
export interface Federation {
  id: string;
  vault_id: string;
  role: FederationRole;
  peer_url: string;
  status: FederationStatus;
  last_acked_seq: number;
  jurisdiction?: string | null;
  created_at: string;
  revoked_at?: string | null;
  // ---- one-way mirrors (M2/M3, docs/SPEC-ESPELHO-SELADO.md) ----
  /** "replica" (two-way) or "mirror" (read-only, home only sends). */
  mode?: 'replica' | 'mirror';
  sever_policy?: 'keep' | 'purge' | string;
  publish?: PublishPolicy | null;
  paused?: boolean;
  /** `org_changed`: waits since the book changed organization, for somebody
   *  who may federate it. Any other pause is the server administrator's. */
  pause_reason?: string;
  last_contact_at?: string | null;
  // Home side of a mirror.
  mirror_acked_seq?: number;
  head_seq?: number;
  lag_seq?: number;
  pending_deletes?: number;
  oldest_pending_delete_at?: string | null;
  /** Oldest pending delete is older than the erasure SLA (24 h). */
  erasure_lagging?: boolean;
  // Mirror side.
  home_seq?: number;
  promoted?: boolean;
  last_integrity_at?: string | null;
}

/** M3: whether a mirror may serve notes publicly (/p/:slug). */
export interface PublishPolicy {
  allowed: boolean;
  /** "flagged" (frontmatter publish: true), "all" or "folder:<prefix>". */
  scope: string;
  /** Let search engines index the pages (default off: noindex). */
  index?: boolean;
}

// POST /api/federation/join response — this server became a follower
// of a remote vault; `vault` is the local replica the caller can open.
export interface FederationJoinResponse {
  vault: InviteVaultSummary;
  federation: Federation;
}

// One row of GET /api/vaults/:vault/federated-members. member_key is
// `username@https://server` — cross-server members can't FK local
// users, so the key is the identity.
export interface FederatedMember {
  member_key: string;
  role_id: string;
  role_name: string;
  joined_at: string;
}

export interface RemoteRole {
  id: string;
  vault_id: string;
  name: string;
  capabilities: string[];
  is_seed: boolean;
}

export interface RemoteMember {
  vault_id: string;
  user_id: string;
  role_id: string;
  username: string;
  display_name: string;
  role_name: string;
  capabilities: string[];
  joined_at: string;
}

export interface NoteSummary {
  id: string;
  vault_id: string;
  path: string;
  title: string;
  created_at: string;
  updated_at: string;
  /** CRDT lineage id of the note (lib/lineage.ts): opaque, compare by
   *  equality only; changes when the server starts a new CRDT history
   *  for this id. Absent on servers that predate it. */
  crdt_epoch?: string | null;
  /** `canvas` for `.canvas` files (JSON Canvas). Absent on older servers. */
  kind?: NoteFileKind;
  /** The kind-index frontmatter subset (SPEC-CORES-TIPOS §3.1); sent by
   *  servers from CT3 on, absent before. */
  meta?: { lumi?: string; type?: string; scope?: string; 'lumi-view'?: string; 'kanban-plugin'?: string; overview?: boolean | string } | null;
}

export type NoteFileKind = 'markdown' | 'canvas';

export interface NoteContent {
  id: string;
  vault_id: string;
  path: string;
  frontmatter: Record<string, unknown>;
  body: string;
  kind?: NoteFileKind;
}

export interface NoteSnapshot {
  id: string;
  path: string;
  text: string;
  vector_clock: string; // base64
  /** Full lib0-v1 state, base64 (CRDT §10 S9). */
  state?: string;
  /** See NoteSummary.crdt_epoch (also on the POST /diff response). */
  crdt_epoch?: string | null;
}

/** GET /api/vaults/:vault/notes/:id/state-vector — cheap ack/lineage
 *  probe without the document body. `state_vector` uses the same
 *  encoding as NoteSnapshot.vector_clock. */
export interface NoteStateVector {
  id?: string;
  crdt_epoch?: string | null;
  /** base64 lib0-v1 state vector. */
  state_vector: string;
}

// Server error envelope — every 4xx / 5xx response. detail is optional
// and free-form; callers usually surface error verbatim. Some newer
// endpoints (owner_protected, Phase O) put the human-readable text in
// `message` instead of `detail` — ApiError normalises both into detail.
export interface ServerError {
  error: string;
  detail?: string;
  message?: string;
  capability?: string; // present on capability_missing
  head?: number; // present on 410 resync_required (changes feed)
  retry_after?: number; // seconds; present on 423 account_locked (login)
  // Operations executor (SPEC-OPS §10.3): the flat whole-request envelope.
  message_pt?: string;
  details?: Record<string, unknown>;
  results?: unknown[];
}

// Thrown by the API client on non-2xx. Code mirrors the server's
// `error` field; status is the HTTP status.
export class ApiError extends Error {
  status: number;
  code: string;
  detail?: string;
  capability?: string;
  /** Seconds until a retry can succeed (423 account_locked, or the
   *  `Retry-After` of a 429). */
  retryAfter?: number;
  /** It answers a request sent again: the first one may have run, with its
   *  answer lost (api.ts `retrying`). */
  replay?: boolean;
  body: ServerError;

  constructor(status: number, body: ServerError) {
    super(body.detail ?? body.message ?? body.error);
    this.body = body;
    this.status = status;
    this.code = body.error;
    this.detail = body.detail ?? body.message ?? body.message_pt;
    this.capability = body.capability;
    if (typeof body.retry_after === 'number' && Number.isFinite(body.retry_after) && body.retry_after >= 0) this.retryAfter = body.retry_after;
  }
}

// View identifiers for the top-level router. Names match the URL
// fragments slice 4.x may eventually use.
export type RouteKind = 'login' | 'vaults' | 'vault';

// The mode setting of lib/themes.ts, the same values as the TUI
// and Apple.
export type ThemeMode = 'dark' | 'light' | 'auto';
