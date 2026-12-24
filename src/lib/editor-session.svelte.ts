// Yjs + WebsocketProvider session for exactly ONE note.
//
// See CRDT-CLIENT-PROTOCOL.md (wave1) for the rules this implements:
//
//   1. Join: the Y.Doc starts EMPTY. The client never seeds it from the
//      REST/markdown body — the server already holds the note text in
//      its own Y.Doc (initialised server-side from the file), and a
//      local insert under our clientID would merge as a second copy of
//      the body (duplication that is then mirrored to disk).
//   2. The editor stays read-only (the view shows a preview) until the
//      provider reports the first `sync` (SyncStep2 received). After
//      that, disconnects keep the doc editable: offline edits are
//      exchanged by y-websocket's step1/step2 handshake on reconnect.
//   3. A session is bound to one (vault, note) for its whole life.
//      Switching notes = destroy() this session + construct a new one;
//      there is no in-place retargeting that could leak the previous
//      note's Y.Doc state into the next note's room.
//   4. Auth failures stop the reconnect loop (close codes 4401/4403/
//      1008, or an HTTP-level upgrade rejection confirmed by an auth
//      probe) instead of hammering the server forever.
//   6. Offline replica (optional `offline` option): after the first
//      SyncStep2 the doc is persisted per (server, user, vault, note)
//      in IndexedDB (lib/replica.ts). A later session for the same note
//      restores that replica into its fresh doc and is editable at
//      once, offline included (CRDT protocol §5: "if it persisted its
//      doc locally it MAY restore that doc and reconnect"). Before
//      EVERY dial of a non-empty doc a lineage gate (lib/lineage.ts)
//      checks that the server still holds the history the replica was
//      forked from; on mismatch the local text becomes a conflict copy
//      and the session stops instead of merging.
//   5. Socket auth (wave 3): when `fetchTicket` is given, every
//      connection attempt — including each automatic reconnect — first
//      fetches a fresh single-use ticket and dials `?ticket=`; older
//      servers (404 on the ticket endpoint) fall back to `?token=`.
//      A 4401 close on a ticketed socket gets ONE retry with a new
//      ticket before it counts as an auth failure (see lib/ws-ticket.ts).
//
// Why imperative (not reactive)? Yjs has its own observer system;
// wrapping Y.Text in a $state proxy fights it. Only connection
// metadata (status, synced, peers, errors) is reactive.
//
// Teardown order matters: destroy provider FIRST so it drops the socket
// without pushing more updates from a torn-down doc, THEN the doc.

import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';
import type { Awareness } from 'y-protocols/awareness';
import type { SessionUser } from './types.ts';
import { wsBase } from './serverurl.ts';
import { serverAllowed } from './fixed-server.ts';
import type { EditorState } from './bookstatus.ts';
import { WsTicketAuth, WsAuthError, createTicketSocketClass, type WsTicket, type WsAuthMode } from './ws-ticket.ts';
import { ApiError } from './types.ts';
import type { LossVerdict, ReadAccess } from './note-loss.ts';
import { scopeKey, type ConflictCopy, type LineageStamp, type OfflineStore, type ReplicaKey, type ReplicaRecord, type RescuedText } from './offline-store.ts';
import { MAX_NAMES, peerName, pickColor, publicName, safeColor } from './presence-user.ts';
import { presenceSelf } from './presence-self.ts';
import { checkLineage, type LINEAGE_REASON, type StateVector } from './lineage.ts';
import { ReplicaPersistence, decodeSVBase64, hasUnsent, svToRecord } from './replica.ts';
import te from './i18n/catalog/editor.ts';

/** Another history, or a note that is gone: rare, so not in this chunk. */
export const parts = { loss: () => import('./editor-loss.ts') };
/** It is precached: one that takes longer than this counts as not there. */
const PART_MS = 8000;
async function lossPart(): ReturnType<typeof parts.loss> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, no) => (timer = setTimeout(() => no(new Error('part: too slow')), PART_MS)));
  return Promise.race([parts.loss(), late]).finally(() => clearTimeout(timer));
}

function probeSV(p: ServerProbe): StateVector | null {
  if (p.sv) return p.sv;
  if (!p.vectorClock) return null;
  try {
    return decodeSVBase64(p.vectorClock);
  } catch {
    return null;
  }
}

export type ConnStatus = 'connecting' | 'connected' | 'disconnected' | 'closed';

export interface Peer {
  clientID: number;
  name: string;
  color: string;
}

/** Transaction origin for local, non-editor writes (e.g. the explicit
 *  "initialise from file" recovery action). Editor keystrokes carry
 *  y-codemirror's YSyncConfig as origin; remote updates carry the
 *  provider instance. */
export const ORIGIN_INIT_FROM_FILE = 'lumi:init-from-file';

/**
 * WebSocket close codes after which reconnecting is pointless.
 *   4401 — token invalid/expired (proposed server code; see spec)
 *   4403 — capability missing (proposed server code)
 *   4404 — note does not exist (proposed server code)
 * (1008, the server's per-user socket cap, is NOT final: the session
 * backs off for 30–60 s and retries, see TOO_MANY_CLOSE_CODE.)
 */
export const FATAL_CLOSE_CODES: Record<number, string> = {
  // Getters: the notice follows the active language.
  get 4401() { return te.session.expired; },
  get 4403() { return te.session.forbidden; },
  get 4404() { return te.session.gone; },
  // access_lost (SPEC-ENTERPRISE §8.8): the note became hidden to this
  // user. Terminal: the doc and its replica are dropped, no copy.
  get 4410() { return te.session.accessLost; },
  // Client-side only (never sent by the server): the lineage gate
  // refused to merge a persisted replica into another CRDT history.
  get 4409() { return te.session.lineage; },
};
/** Policy violation: the server's per-user concurrent-socket cap. Not
 *  final: back off for a long while and retry (other tabs or panes may
 *  close meanwhile), with a calm notice instead of a dead view. */
export const TOO_MANY_CLOSE_CODE = 1008;
export const tooManyNotice = (): string => te.session.tooMany;
/** Backoff after a 1008: 30 s, then 60 s, plus up to 5 s of jitter. */
export function tooManyBackoffMs(attempt: number, rand: () => number = Math.random): number {
  return (attempt <= 0 ? 30_000 : 60_000) + Math.floor(rand() * 5_000);
}
/** The server answers, keeps the socket open, and does not get further with our
 *  edits for this long: it dropped one, and holds back all that came after. */
export const STALL_MS = 3000;
/** A new handshake sends what is missing. The wait before the next one doubles
 *  up to the max; it starts over after a minute in which none was due.
 *
 *  Not seen from here: a deletion that was dropped. Deleting does not move the
 *  state vector, so the edit counts as delivered; the next handshake, whatever
 *  causes it, sends it again. A server that closes the socket when it could not
 *  take an update covers it (`redials`, below). */
const REJOIN_MS = 10_000;
const REJOIN_MAX_MS = 300_000;
const REJOIN_CALM_MS = 60_000;
/** Doubles up to the max, ±20 % so the open notes of everybody don't come back
 *  together. */
export function backoffMs(first: number, attempt: number, max: number, rand: () => number = Math.random): number {
  return Math.round(Math.min(first * 2 ** attempt, max) * (0.8 + 0.4 * rand()));
}
/** The longest wait between two confirmations while edits are unsent, also
 *  while somebody types without a pause. */
const CONFIRM_MAX_MS = 10_000;
/** The server has not said for this long whether it has our edits. */
export const ANSWER_MS = 4000;
/** Closes that say nothing about what we sent: the network, a page that goes, a
 *  server that restarts. */
const PLAIN_CLOSE_CODES: ReadonlySet<number> = new Set([1000, 1001, 1005, 1006, 1012]);
/** y-websocket starts its wait over whenever a socket opens, so one that is
 *  opened and closed again would be dialled ten times a second. The first close
 *  is left to it; then 1 s, doubling up to the max, until a socket has been in
 *  sync for the calm time. Any code that is not plain is the server's no to
 *  something, and the handshake may bring the same thing again. */
const REFUSED_MAX_MS = 15_000; // others wait that long to see the edits
const REFUSED_CALM_MS = 60_000;
const DROPPED_MAX_MS = 30_000;
const DROPPED_CALM_MS = 10_000;
/** Client-side close code raised by the lineage gate. */
export const LINEAGE_CLOSE_CODE = 4409;
const NOTE_GONE_CLOSE_CODE = 4404;
/** Close `4410 access_lost` (SPEC-ENTERPRISE §8.8, CRDT protocol §5). */
export const ACCESS_LOST_CLOSE_CODE = 4410;
/** Server restart/rebuild ("mirror_rebuild" on a read-only view). */
export const MIRROR_REBUILD_CLOSE_CODE = 1012;
export const readOnlyRefused = (): string => te.session.readOnlyRefused;
const AUTH_CLOSE_CODE = 4401;

/** Minimal surface of y-websocket's provider that the session uses.
 *  Lets tests inject a fake that simulates the server. */
export interface ProviderLike {
  awareness: Awareness;
  synced: boolean;
  on(event: string, fn: (...args: any[]) => void): void;
  off(event: string, fn: (...args: any[]) => void): void;
  disconnect(): void;
  /** Reopen after `disconnect()` (y-websocket's `connect`). */
  connect?(): void;
  /** The history (`crdt_epoch`) the doc is of: only tabs with the same one
   *  share text directly, and none while it is not known. */
  shareAs?(epoch: string | null | undefined): void;
  destroy(): void;
}

export interface ProviderFactoryOpts {
  /** Static query params (legacy token mode). */
  params: Record<string, string>;
  /** Per-attempt auth params (ticket mode). When present it must be
   *  called once for EVERY connection attempt, reconnects included. */
  resolveParams?: () => Promise<Record<string, string>>;
  /** Underlying WebSocket implementation (tests). */
  WebSocketImpl?: typeof WebSocket;
  /** `origin|user`: tabs share a note's text directly (BroadcastChannel)
   *  only inside one account. */
  scope?: string | null;
  /** See `ProviderLike.shareAs`. */
  epoch?: string | null;
}

export type ProviderFactory = (
  serverUrl: string,
  room: string,
  doc: Y.Doc,
  opts: ProviderFactoryOpts,
) => ProviderLike;

export type AuthProbeResult = 'ok' | 'unauthorized' | 'unknown';

/** What the server says about a note right now (REST). */
export interface ServerProbe {
  /** Server state vector, decoded… */
  sv?: StateVector | null;
  /** …or as GET /snapshot `vector_clock` (base64), decoded here. */
  vectorClock?: string | null;
  lineage: LineageStamp;
  /** Current server text (GET /snapshot `text`), when fetched. */
  text?: string | null;
}

/** How long a `yes` counts. */
const READ_OK_MS = 10_000;
/** The wait after the first `unknown` read check; it doubles up to the max. */
const READ_RETRY_MS = 1000;
const READ_RETRY_MAX_MS = 60_000;

export interface OfflineOptions {
  store: OfflineStore;
  key: ReplicaKey;
  /** Replica loaded by the caller (null = none: fresh join). */
  initial: ReplicaRecord | null;
  /** Lineage stamp from the note metadata at open time. */
  lineage: LineageStamp;
  /** REST probe. `full` = also the metadata needed for the lineage
   *  check; otherwise only the state vector (pending confirmation). */
  probe: (full: boolean) => Promise<ServerProbe>;
  /** A conflict copy was saved (lineage mismatch / note deleted). */
  onConflict?: (c: ConflictCopy) => void;
  /** After a 404 / 4404: deleted (copy), hidden (drop), re-keyed (move),
   *  not known (keep) or refused without a reason (withhold), read from /changes
   *  (SPEC-ENTERPRISE §8.8). Omitted = every 404 is a deletion. */
  goneVerdict?: () => Promise<LossVerdict>;
  /** Unsent text that can neither be sent nor stored: offered for download. */
  onRescue?: (item: RescuedText) => void;
  /** After a 4403: may this account still READ the note? The text is only
   *  offered after a `yes`; `no` drops it (SPEC-ENTERPRISE T24), `gone` asks
   *  `goneVerdict`, `unknown` (or no answer) keeps it in memory. */
  canRead?: () => Promise<ReadAccess>;
  /** Somebody else signed in under this account's name (another user id):
   *  nobody will send these edits any more. */
  replaced?: () => boolean;
  /** Close 4410: the coordinator drops this note's conflict copies too. */
  onAccessLost?: () => Promise<void> | void;
  /** The server refuses the note and nothing says why: the stored text
   *  stays, out of reach. `unsure`: why could not be asked. */
  onWithheld?: (unsure?: { behind?: boolean; asked?: boolean }) => Promise<void> | void;
  /** Close 4403 `update_refused`: the server will never take what is unsent. */
  onUpdateRefused?: () => void;
  title?: () => string | null;
  /** pagehide/visibilitychange target (tests pass null). */
  win?: Pick<Window, 'addEventListener' | 'removeEventListener'> | null;
  /** Idle time after a live local edit before confirming it reached
   *  the server. */
  confirmDelayMs?: number;
}

export interface EditorSessionOptions {
  /** Normalised HTTP base URL of the server the ACTIVE BOOK's account
   *  lives on (SPEC-LIVROS: editor uses the book's account). Required:
   *  there is no global server any more. */
  serverUrl: string;
  /** `origin|user` of that account; the session keeps it for life. */
  scope?: string;
  providerFactory?: ProviderFactory;
  /** Called after repeated failed connection attempts to tell an
   *  HTTP-level 401 upgrade rejection (browser sees close 1006) apart
   *  from a network blip — typically GET /api/users/me on the book's
   *  account client. Default: 'unknown' (keep retrying). */
  probeAuth?: () => Promise<AuthProbeResult>;
  /** Called once when the session concludes the token is dead. */
  onAuthFailure?: () => void;
  /** Consecutive never-opened attempts before probing auth. */
  probeAfterFailures?: number;
  /** POST /api/vaults/:vault/notes/:id/ws-ticket on the book's
   *  account. When omitted the session dials `?token=` (legacy). */
  fetchTicket?: () => Promise<WsTicket>;
  /** Current account token, read at dial time for the `?token=`
   *  fallback (re-login rotates it). Defaults to the constructor token. */
  getToken?: () => string | null;
  /** Underlying WebSocket implementation (tests). */
  WebSocketImpl?: typeof WebSocket;
  /** Offline replica + lineage gate (omit = in-memory only, as before). */
  offline?: OfflineOptions;
  /** Background flush of a persisted replica: no presence broadcast. */
  headless?: boolean;
  /** Read-only live view (viewer without note.edit, mirror book): the
   *  ticket is minted with mode "read"; the session receives updates and
   *  never sends any (no doc updates, no presence). */
  readOnly?: boolean;
}

export const defaultProviderFactory: ProviderFactory = (serverUrl, room, doc, opts) => {
  const Impl = opts.WebSocketImpl ?? globalThis.WebSocket;
  const WebSocketPolyfill = opts.resolveParams ? createTicketSocketClass(opts.resolveParams, Impl) : Impl;
  const p = new WebsocketProvider(serverUrl, room, doc, {
    connect: false, // the channel is scoped first
    params: opts.params,
    WebSocketPolyfill,
    // Not a y-websocket option (ignored by it); lets a test double that
    // replaces the provider class see the per-attempt resolver.
    ...({ resolveParams: opts.resolveParams } as object),
  });
  // Two accounts on one note never hand each other text: it would go out
  // as the wrong one, and one of them may not be allowed to read it. Nor do
  // two histories of one id: a tab left in the background may hold the old one.
  const channel = `${p.bcChannel}#${opts.scope ?? ''}#`;
  const like = p as unknown as ProviderLike;
  like.shareAs = (epoch) => {
    if (p.bcconnected) {
      if (p.bcChannel === channel + epoch) return;
      p.disconnectBc();
    }
    p.disableBc = !epoch;
    p.bcChannel = channel + epoch;
    if (epoch && p.shouldConnect) p.connectBc();
  };
  like.shareAs(opts.epoch);
  p.connect?.();
  return like;
};

async function defaultProbeAuth(): Promise<AuthProbeResult> {
  return 'unknown';
}

export class EditorSession {
  // ---- reactive surface ----
  status = $state<ConnStatus>('connecting');
  /** True once the first SyncStep2 arrived. Never flips back: after
   *  the initial sync the local doc is a valid replica and stays
   *  editable while offline. */
  synced = $state(false);
  /** Y.Text was empty right after the initial sync. Combined with a
   *  non-empty file body this means the server never initialised the
   *  note's CRDT state (legacy note) — see view recovery action. */
  emptyAtSync = $state(false);
  peers = $state<Peer[]>([]);
  lastError = $state<string | null>(null);
  /** Reconnecting was stopped for good (auth/permission/policy). */
  stopped = $state(false);
  /** "Pendente" for the UI (SPEC-LIVROS §4.2): local edits the server
   *  is not known to have, while not live. Without the offline option:
   *  edits made while disconnected, cleared by the next SyncStep2. With
   *  it: `unsent` and not streaming on a live socket (or the live
   *  confirmation failed). */
  pending = $state(false);
  /** Local edits not yet covered by a confirmed server state vector
   *  (offline option only; persisted with the replica). */
  unsent = $state(false);
  /** The doc was restored from a persisted replica: editable before
   *  (and without) a SyncStep2. */
  restored = $state(false);
  /** Lineage mismatch: the replica was NOT merged; its text was kept
   *  as a conflict copy. The view rebuilds a fresh session. */
  lineageConflict = $state<{ reason: string; copy: ConflictCopy | null } | null>(null);
  /** Provider reports a completed handshake on the CURRENT connection
   *  (flips back to false on disconnect, unlike `synced`). */
  liveSynced = $state(false);
  /** Read-only live view: never sends (see EditorSessionOptions.readOnly). */
  readonly readOnly: boolean;
  /** The server rebuilt the note under this read-only view (close 1012
   *  mirror_rebuild): this doc must not be reused. The view joins a
   *  NEW empty session (protocol rule 4). */
  rejoin = $state(false);
  /** Close 4410 access_lost (SPEC-ENTERPRISE §8.8): the note became
   *  hidden to this user. The view hides the body and shows lastError. */
  accessLost = $state(false);
  private ended = $state(false);
  /** This device takes the text (see ReplicaPersistence.canStore). */
  canStore = $state(false);
  /** The account's data was wiped from this device under the session: it
   *  never sends or resumes again, and the view builds a new one (`rejoin`). */
  private wiped = false;
  private readonly wipesAtOpen: number;
  private partFailures = 0;
  /** The note is gone, and nobody could say how: asked again by `settle`. */
  /** Not private, like the others without it: editor-loss.ts. */
  goneUnknown = false;
  /** `settle` is asking again why the note is gone. */
  private asking = false;
  private readAt = 0;
  private readCheck = false;
  private readWait = 0;
  private readNext = 0;
  goneHandled = false;
  /** Stopped because the sign-in ended: resumes when the SAME account signs
   *  in again (its token changes). */
  private authTimer: ReturnType<typeof setInterval> | null = null;

  /** CRDT-CLIENT-PROTOCOL §2.1 state, for the book sync indicator. */
  get protocolState(): EditorState {
    if (this.destroyed) return 'closed';
    if (this.stopped) return 'CLOSED';
    if (this.status === 'connected') return this.liveSynced ? 'LIVE' : 'SYNCING';
    if (!this.synced && !this.restored) return 'CONNECTING';
    return 'OFFLINE';
  }

  /** The editor may be mounted: first SyncStep2 seen, or a replica
   *  restored (a valid local replica, never a seed). */
  get editable(): boolean {
    return !this.ended && !this.accessLost && !this.wiped && (this.synced || this.restored);
  }

  /** The edits have been handed over (a copy, a move) and nothing typed from
   *  here on would be kept: the editor stays on screen, read-only. */
  get frozen(): boolean {
    return this.ended && !this.accessLost && !this.wiped && (this.synced || this.restored);
  }

  /** Nothing may be typed any more; the final text. */
  freeze(): string {
    this.ended = true;
    if (!this.destroyed) this.undoManager.clear(); // undo writes past the view
    return this.ytext.toString();
  }

  // ---- nothing typed is lost (lib/session-pool.ts) ----

  /** Unsent edits only this tab's memory holds. Without the offline option
   *  that is any `pending` edit; with it, one the store has not taken
   *  (no IndexedDB, a write that failed or has not run yet). */
  get atRisk(): boolean {
    // Withheld (`goneUnknown`, or asked again now): off the screen, and still
    // only here.
    if (this.destroyed || this.readOnly || (this.accessLost && !this.goneUnknown && !this.asking)) return false;
    const p = this.persistence;
    return p ? !p.isKilled && p.unsent && !p.stored : this.pending;
  }

  /** Live, and the server is about to confirm the last edits. */
  get settling(): boolean {
    return !this.destroyed && !!this.persistence?.unsent && !this.persistence.isKilled && this.status === 'connected' && this.liveSynced;
  }

  /** `origin|user` the edits belong to; it never changes. */
  readonly scope: string | null;
  /** The account's username, for labels (the book may be bound to another
   *  account by now). */
  readonly username: string;

  async settle(): Promise<void> {
    if (this.goneUnknown) {
      this.goneUnknown = false;
      this.goneHandled = false;
      this.asking = true;
      try {
        await this.handleNoteGone();
      } finally {
        this.asking = false;
      }
      return;
    }
    await this.persistence?.flush();
    await this.confirmNow();
  }

  /** The server refused these edits for good: hand the text over, once it
   *  says the account may still read the note. An ended sign-in is not that:
   *  the edits wait for the account to come back. */
  rescue(): boolean {
    if (this.offline?.replaced?.()) {
      this.handOver(); // offered to its own account only (offline.offers)
      return true;
    }
    if (!this.stopped || this.authTimer || this.goneHandled || !this.offline?.onRescue) return false;
    if (Date.now() - this.readAt > READ_OK_MS) {
      void this.checkRead();
      return false;
    }
    this.handOver();
    return true;
  }

  /** A 4403 may mean the note is hidden from this account now. */
  private async checkRead(): Promise<void> {
    const ask = this.offline?.canRead;
    if (!ask || this.readCheck || this.goneHandled || Date.now() < this.readNext) return;
    this.readCheck = true;
    const r = await ask().catch(() => 'unknown' as const);
    this.readCheck = false;
    this.readWait = r === 'unknown' ? Math.min(Math.max(this.readWait * 2, READ_RETRY_MS), READ_RETRY_MAX_MS) : 0;
    this.readNext = Date.now() + this.readWait;
    if (r === 'yes') this.readAt = Date.now();
    else if (r === 'no') await this.handleAccessLost();
    else if (r === 'gone' && !this.destroyed) await this.handleNoteGone();
  }

  handOver(): void {
    const r = this.persistence?.unsentText();
    if (r?.text) this.offline?.onRescue?.(r);
  }

  // ---- plain, owned by Yjs ----
  readonly vaultID: string;
  readonly noteID: string;
  readonly ydoc: Y.Doc;
  readonly ytext: Y.Text;
  readonly undoManager: Y.UndoManager;
  readonly provider: ProviderLike;

  private destroyed = false;
  private openedThisAttempt = false;
  private failedAttempts = 0;
  private tooManyAttempts = 0;
  private redialTimer: ReturnType<typeof setTimeout> | undefined;
  private probing = false;
  private syncWaiters: Array<() => void> = [];
  readonly offline: OfflineOptions | null;
  readonly persistence: ReplicaPersistence | null;
  private confirmTimer: ReturnType<typeof setTimeout> | null = null;
  private confirmFailures = 0;
  private confirmStuck = false;
  /** What the server had of our edits when it last got further, and since when. */
  private stall: { had: string; since: number; times: number } | null = null;
  private rejoins = 0;
  private rejoinAt = 0;
  /** The next confirmation is not put off beyond this. */
  private confirmBy = 0;
  /** When this socket got in sync (0: not yet). */
  private syncedAt = 0;
  private redials = 0;
  /** In this series of short-lived sockets the server closed one with a no. */
  private refused = false;
  /** Until a socket opens: we wait only because sockets kept dropping. */
  private waitsOnDrop = false;
  /** Ticket resolver (null = legacy token-only session). */
  private readonly wsAuth: WsTicketAuth | null;
  /** The one-shot "4401 → fetch a new ticket" retry was used and no
   *  handshake has succeeded since. */
  private authRetryUsed = false;
  private readonly opts: Required<
    Omit<EditorSessionOptions, 'onAuthFailure' | 'serverUrl' | 'fetchTicket' | 'getToken' | 'WebSocketImpl' | 'offline' | 'headless' | 'readOnly' | 'scope'>
  > &
    Pick<EditorSessionOptions, 'onAuthFailure'>;

  /** How the socket authenticates: 'ticket', 'token' (legacy server or
   *  no ticket support configured) or 'unknown' before the first dial. */
  get authMode(): WsAuthMode {
    return this.wsAuth ? this.wsAuth.mode : 'token';
  }

  private readonly onStatus = (ev: { status: string }) => {
    if (this.destroyed || this.stopped) return;
    if (ev.status === 'connected') {
      this.openedThisAttempt = true;
      this.clearRedial();
      this.syncedAt = 0;
      this.stall = null; // of this socket
      this.failedAttempts = 0;
      this.lastError = null;
      this.status = 'connected';
      this.askWhoIsHere();
    } else if (ev.status === 'connecting') {
      this.status = 'connecting';
      this.liveSynced = false;
    } else {
      this.status = 'disconnected';
      this.liveSynced = false;
      this.presenceAfterClose();
    }
    this.updatePending();
  };

  /** The server tells the others that we left with a clock one above our last
   *  one, and they only take us back for a newer state: twice up. The others
   *  were taken off here, but their clocks were kept, so the state they still
   *  have would be ignored until they move: forgotten too. */
  private presenceAfterClose(): void {
    const a = this.provider.awareness;
    for (const id of [...a.meta.keys()]) if (id !== a.clientID && !a.states.has(id)) a.meta.delete(id);
    const me = a.getLocalState();
    if (!me) return;
    a.setLocalState(me);
    a.setLocalState(me);
  }

  /** QueryAwareness: the server answers with those in the note now; without
   *  it they show up one by one, as they move. */
  private askWhoIsHere(): void {
    const ws = (this.provider as { ws?: { send?(data: Uint8Array): void } | null }).ws;
    try { ws?.send?.(new Uint8Array([3])); } catch {}
  }

  private readonly onSync = (isSynced: boolean) => {
    if (this.destroyed) return;
    if (!isSynced) {
      this.liveSynced = false;
      return;
    }
    this.liveSynced = true;
    this.syncedAt = Date.now();
    // A full handshake proves the credentials work: re-arm the one-shot
    // 4401 ticket retry.
    this.authRetryUsed = false;
    this.tooManyAttempts = 0;
    if (this.offline) {
      // The server's Step2 can arrive before it applied ours: confirm
      // through its state vector instead of assuming.
      this.persistence?.activate();
      if (this.unsent) this.scheduleConfirm(0);
      this.updatePending();
    } else {
      // SyncStep2 after (re)connecting: offline edits were exchanged.
      this.pending = false;
    }
    if (this.synced) return;
    this.emptyAtSync = this.ytext.length === 0;
    this.synced = true;
    const waiters = this.syncWaiters;
    this.syncWaiters = [];
    for (const w of waiters) w();
  };

  private readonly onClose = (ev: CloseEvent | null) => {
    if (this.destroyed || this.stopped) return;
    const code = ev?.code;
    if (this.readOnly && code === MIRROR_REBUILD_CLOSE_CODE) {
      // The server's doc for this note was rebuilt: reconnecting with
      // this doc would offer it items the server no longer has.
      this.stopped = true;
      this.status = 'closed';
      this.rejoin = true;
      try { this.provider.disconnect(); } catch {}
      return;
    }
    if (code === ACCESS_LOST_CLOSE_CODE) {
      // Never reconnect, never copy, never offer the text for export.
      this.stop(FATAL_CLOSE_CODES[ACCESS_LOST_CLOSE_CODE]);
      void this.handleAccessLost();
      return;
    }
    if (this.readOnly && code === 4403) {
      this.stop(readOnlyRefused());
      return;
    }
    if (code === AUTH_CLOSE_CODE && this.authMode === 'ticket' && !this.authRetryUsed) {
      // Ticket rejected (expired in flight, replayed, server restart):
      // let y-websocket reconnect — the next attempt fetches a NEW
      // ticket. A second 4401 before any successful handshake is an
      // auth failure.
      this.authRetryUsed = true;
      this.openedThisAttempt = false;
      return;
    }
    if (code === TOO_MANY_CLOSE_CODE) {
      this.backOffTooMany();
      return;
    }
    if (code != null && this.openedThisAttempt && !(code in FATAL_CLOSE_CODES)) {
      const plain = PLAIN_CLOSE_CODES.has(code);
      if (this.syncedAt && Date.now() - this.syncedAt >= (plain ? DROPPED_CALM_MS : REFUSED_CALM_MS)) {
        this.redials = 0;
        this.refused = false;
      }
      if (!plain) this.refused = true;
      if (this.redials++) {
        this.dialLater(backoffMs(1000, this.redials - 2, plain ? DROPPED_MAX_MS : REFUSED_MAX_MS), !this.refused);
        return;
      }
    }
    if (code === 4403 && ev?.reason === 'update_refused') {
      // The person may edit, but not send this: every dial would send it again.
      // Nor what would be typed after it: read-only, and it can be copied.
      this.freeze();
      const p = this.persistence;
      this.stop(this.canStore ? te.session.updateRefused : te.session.updateRefusedHere);
      void p?.flush().then(() => {
        if (!p.stored && !this.isWiped) this.lastError = te.session.updateRefusedHere;
      });
      this.offline?.onUpdateRefused?.();
      return;
    }
    if (code === NOTE_GONE_CLOSE_CODE) void this.handleNoteGone();
    if (code != null && code in FATAL_CLOSE_CODES) {
      if (code === AUTH_CLOSE_CODE) this.stopAuth();
      else this.stop(FATAL_CLOSE_CODES[code]);
      if (code === 4403) void this.checkRead();
      return;
    }
    if (this.openedThisAttempt) {
      this.failedAttempts = 0;
    } else {
      this.failedAttempts++;
      if (this.failedAttempts >= this.opts.probeAfterFailures) void this.maybeProbeAuth();
    }
    this.openedThisAttempt = false;
  };

  private readonly onDocUpdate = (_u: Uint8Array, origin: unknown) => {
    if (this.destroyed || origin === this.provider) return;
    if (this.readOnly) {
      // Never sent (the provider's update handler is detached), but the
      // doc now differs from the server's: stop rather than offer it
      // on the next handshake (the server would close with 4403).
      this.stop(te.session.localBlocked);
      return;
    }
    if (this.offline) {
      // Persistence tracks `unsent`; while live, confirm once idle.
      if (this.status === 'connected' && this.liveSynced) this.scheduleConfirm();
      this.updatePending();
      return;
    }
    // A local edit while not live on a synced connection is "pending"
    // until the next SyncStep2.
    if (!(this.status === 'connected' && this.liveSynced)) this.pending = true;
  };

  private readonly onAwareness = () => {
    if (this.destroyed) return;
    this.peers = collectPeers(this.provider.awareness);
  };

  private onWiped(): void {
    if (this.destroyed || this.wiped) return;
    this.wiped = true;
    this.clearAuthTimer();
    this.unsent = false;
    this.stop(this.lastError ?? '');
    this.updatePending();
    this.rejoin = true;
  }

  constructor(
    vaultID: string,
    noteID: string,
    token: string,
    user: SessionUser,
    options: EditorSessionOptions,
  ) {
    // A fixed-server build opens no socket to another server (LUMI-365).
    if (!serverAllowed(options.serverUrl ?? '')) throw new ApiError(0, { error: 'other_server' });
    this.vaultID = vaultID;
    this.noteID = noteID;
    this.user = user;
    this.username = user.username;
    this.scope = options.scope ?? (options.offline ? scopeOf(options.offline.key) : null);
    this.opts = {
      providerFactory: options.providerFactory ?? defaultProviderFactory,
      probeAuth: options.probeAuth ?? defaultProbeAuth,
      probeAfterFailures: options.probeAfterFailures ?? 2,
      onAuthFailure: options.onAuthFailure,
    };

    // Fresh, EMPTY doc per session. Never seeded locally — the only
    // thing ever loaded into it before the server's SyncStep2 is a
    // replica of this same note persisted after an earlier SyncStep2.
    this.ydoc = new Y.Doc();
    this.ytext = this.ydoc.getText('content');
    // Tracks only origins registered by the editor views (their
    // YSyncConfig) and the structured views ('lumi:op', SPEC-OPS §11) — never
    // the default `null` origin, so no untagged write (task toggle,
    // recovery) can ever be undone as if it were the user's edit.
    this.undoManager = new Y.UndoManager(this.ytext, { trackedOrigins: new Set() });
    this.readOnly = options.readOnly === true;
    // A read-only view keeps no offline replica (nothing to send later).
    this.offline = this.readOnly ? null : (options.offline ?? null);
    this.wipesAtOpen = this.wipesNow();
    this.persistence = this.offline
      ? new ReplicaPersistence({
          store: this.offline.store,
          key: this.offline.key,
          doc: this.ydoc,
          initial: this.offline.initial,
          lineage: this.offline.lineage,
          isRemote: (origin) => origin === this.provider && this.provider != null,
          onUnsent: (u) => {
            this.unsent = u;
            this.updatePending();
          },
          onStored: () => (this.canStore = !!this.persistence?.canStore),
          onWiped: () => this.onWiped(),
          onRefused: () => this.onRefused(),
          title: this.offline.title,
          win: this.offline.win,
        })
      : null;
    this.canStore = !!this.persistence?.canStore;
    if (this.persistence?.restored) {
      this.restored = true;
      this.unsent = this.persistence.unsent;
    }

    // y-websocket appends `room` to serverUrl as a path segment and
    // `params` as the query string → /api/vaults/:v/notes/:id/sync.
    const serverUrl = `${wsBase(options.serverUrl)}/api/vaults/${vaultID}/notes`;
    const room = `${encodeURIComponent(noteID)}/sync`;
    const getToken = options.getToken ?? (() => token);
    this.wsAuth = options.fetchTicket ? new WsTicketAuth(options.fetchTicket, getToken) : null;
    // Ticket mode and the offline lineage gate both need an async step
    // before every dial → per-attempt resolver.
    this.getToken = getToken;
    this.provider = this.opts.providerFactory(serverUrl, room, this.ydoc, this.wsAuth || this.offline
      ? { params: {}, resolveParams: () => this.resolveParams(), WebSocketImpl: options.WebSocketImpl, scope: this.scope, epoch: this.restored ? this.persistence?.lineage.epoch : null }
      : { params: { token }, WebSocketImpl: options.WebSocketImpl, scope: this.scope });

    if (this.readOnly) {
      // Never send: no doc updates (detach y-websocket's update
      // handler) and no presence.
      const p = this.provider as unknown as { _updateHandler?: (u: Uint8Array, o: unknown) => void };
      if (p._updateHandler) this.ydoc.off('update', p._updateHandler);
      this.provider.awareness.setLocalState(null);
    } else if (options.headless) {
      this.provider.awareness.setLocalState(null);
    } else {
      this.appear();
    }
    this.provider.on('status', this.onStatus);
    this.provider.on('sync', this.onSync);
    this.provider.on('connection-close', this.onClose);
    globalThis.addEventListener?.('online', this.onOnline);
    this.provider.awareness.on('change', this.onAwareness);
    this.ydoc.on('update', this.onDocUpdate);
    // The provider may already be synced if the factory completed the
    // handshake synchronously (tests) — honour that.
    if (this.provider.synced) this.onSync(true);
    this.updatePending();
  }

  private readonly getToken: () => string | null;
  private readonly user: SessionUser;

  /** Show the person to the others. A headless session (a task toggled from
   *  the reader) starts without it; the pane that takes it over calls this. */
  appear(): void {
    const a = this.provider.awareness;
    if (this.readOnly || this.destroyed || a.getLocalState()?.user) return;
    const color = pickColor(this.user.username);
    a.setLocalState({ ...a.getLocalState(), user: { name: publicName(this.user), color, colorLight: color + '33' } });
    void this.nameSelf();
  }

  /** Never the username, nor the account's id: the others would read them. */
  private async nameSelf(): Promise<void> {
    const self = await presenceSelf(this.user.id, this.vaultID, this.noteID);
    const a = this.provider.awareness;
    const user = a.getLocalState()?.user;
    if (self && user && !this.destroyed) a.setLocalStateField('user', { ...user, self });
  }

  /** Resolves after the initial sync (immediately if already synced).
   *  Never resolves for a session destroyed before syncing. */
  whenSynced(): Promise<void> {
    if (this.synced) return Promise.resolve();
    return new Promise((resolve) => this.syncWaiters.push(resolve));
  }

  /** Recovery for notes whose server-side CRDT was never initialised
   *  (synced doc is empty but the markdown file is not). Explicit user
   *  action only — automatic seeding is exactly the duplication bug. */
  initialiseFromFile(body: string): boolean {
    if (!this.synced || this.destroyed || this.ytext.length !== 0 || body === '') return false;
    this.ydoc.transact(() => this.ytext.insert(0, body), ORIGIN_INIT_FROM_FILE);
    this.emptyAtSync = false;
    return true;
  }

  /** Tear down provider + doc. Idempotent. A destroyed session cannot
   *  be reopened — construct a new one. */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.clearAuthTimer();
    if (this.confirmTimer) clearTimeout(this.confirmTimer);
    this.confirmTimer = null;
    this.clearRedial();
    globalThis.removeEventListener?.('online', this.onOnline);
    // Encodes the state synchronously, so it is safe before the doc
    // is destroyed below.
    void this.persistence?.close();
    try { this.provider.awareness.off('change', this.onAwareness); } catch {}
    try { this.ydoc.off('update', this.onDocUpdate); } catch {}
    try { this.provider.off('status', this.onStatus); } catch {}
    try { this.provider.off('sync', this.onSync); } catch {}
    try { this.provider.off('connection-close', this.onClose); } catch {}
    try { this.provider.destroy(); } catch {}
    try { this.undoManager.destroy(); } catch {}
    try { this.ydoc.destroy(); } catch {}
    this.syncWaiters = [];
    this.peers = [];
    this.status = 'closed';
  }

  /** Its account's or its book's text was erased from this device since it
   *  opened: nothing of it is stored or offered. Not `isKilled`: a session that
   *  just closed still makes its copy. */
  get isWiped(): boolean {
    return this.wiped || this.wipesNow() !== this.wipesAtOpen;
  }
  private wipesNow(): number {
    const { offline: o } = this;
    return o ? o.store.wipes(scopeOf(o.key), o.key.vaultID) : 0;
  }

  get isDestroyed(): boolean {
    return this.destroyed;
  }

  /** Auth params for one connection attempt (ticket mode). A rejected
   *  account token is definitive: stop before the socket even reports
   *  the failed attempt. */
  private async resolveParams(): Promise<Record<string, string>> {
    if (this.destroyed || this.stopped) throw new WsAuthError(1006, 'session closed');
    try {
      if (this.offline) {
        await this.lineageGate();
        if (this.destroyed || this.stopped) throw new WsAuthError(1006, 'session closed');
      }
      if (!this.wsAuth) {
        const t = this.getToken();
        if (!t) throw new WsAuthError(4401, 'no token');
        return { token: t };
      }
      const params = await this.wsAuth.params();
      // A server that ships a CRDT epoch in the ticket response gets a
      // last check right before the dial.
      const epoch = this.wsAuth.lastEpoch;
      if (epoch && this.persistence) {
        const local = this.persistence.lineage.epoch;
        if (local && local !== epoch && this.hasContent()) {
          await this.handleLineageMismatch('epoch', null);
          throw new WsAuthError(LINEAGE_CLOSE_CODE, 'lineage mismatch');
        }
        this.persistence.updateLineage({ epoch });
      }
      this.provider.shareAs?.(epoch);
      return params;
    } catch (e) {
      if (!this.destroyed && e instanceof WsAuthError && e.closeCode === NOTE_GONE_CLOSE_CODE) {
        void this.handleNoteGone();
      }
      if (!this.destroyed && !this.stopped && e instanceof WsAuthError && e.closeCode in FATAL_CLOSE_CODES) {
        if (e.closeCode === AUTH_CLOSE_CODE) this.stopAuth();
        else this.stop(FATAL_CLOSE_CODES[e.closeCode]);
        if (e.closeCode === 4403) void this.checkRead();
      }
      throw e;
    }
  }

  private hasContent(): boolean {
    return Y.decodeStateVector(Y.encodeStateVector(this.ydoc)).size > 0;
  }

  /**
   * Before dialling with a non-empty doc: make sure the server still
   * holds the CRDT history this doc belongs to (lib/lineage.ts). Runs
   * for every attempt, so a server reset while we were offline is
   * caught on reconnect too. An empty doc has nothing to protect.
   */
  private async lineageGate(): Promise<void> {
    const off = this.offline;
    const p = this.persistence;
    if (!off || !p || !this.hasContent()) return;
    let probe: ServerProbe;
    try {
      probe = await off.probe(true);
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.status === 404) throw new WsAuthError(4404, 'note not found');
        if (e.status === 401) throw new WsAuthError(4401, 'probe unauthorized');
        if (e.status === 403) throw new WsAuthError(4403, 'probe forbidden');
      }
      throw new WsAuthError(1006, e instanceof Error ? e.message : 'lineage probe failed');
    }
    if (this.destroyed) throw new WsAuthError(1006, 'session closed');
    const verdict = checkLineage(
      { stamp: p.lineage, sv: Y.decodeStateVector(Y.encodeStateVector(this.ydoc)), localClients: p.localClients },
      { stamp: probe.lineage, sv: probeSV(probe) },
    );
    if (!verdict.ok) {
      await this.handleLineageMismatch(verdict.reason, probe.text ?? null);
      throw new WsAuthError(LINEAGE_CLOSE_CODE, 'lineage mismatch');
    }
    p.updateLineage(probe.lineage);
    const sv = probeSV(probe);
    if (sv) p.acknowledge(sv);
  }

  /** Another history has the note id (editor-loss.ts). Never merges. */
  private async handleLineageMismatch(reason: keyof typeof LINEAGE_REASON, serverText: string | null): Promise<void> {
    const part = await lossPart().catch(() => {
      // Not there: this attempt fails like one without a network, and the next
      // one, which asks the server first, is not soon.
      if (!this.destroyed && !this.stopped) this.dialLater(backoffMs(REJOIN_MS, this.partFailures++, REJOIN_MAX_MS), true);
      throw new WsAuthError(1006, 'lineage: not loaded');
    });
    this.partFailures = 0;
    await part.otherHistory(this, reason, serverText);
  }

  /** The same as a 4404 close, which may never come. */
  private onRefused(): void {
    if (this.destroyed || this.goneHandled) return;
    // Nothing unsent to decide about, and a rule may have hidden it.
    const clean = !this.persistence?.unsent;
    void this.handleNoteGone();
    if (!this.stopped) this.stop(FATAL_CLOSE_CODES[NOTE_GONE_CLOSE_CODE]);
    if (clean) this.hide();
  }

  /** The view shows the notice instead of the text. */
  hide(notice = FATAL_CLOSE_CODES[ACCESS_LOST_CLOSE_CODE]): void {
    this.accessLost = true;
    this.lastError = notice;
  }

  /** The note is gone on the server (4404 / probe 404 / tombstone): what
   *  becomes of the text is editor-loss.ts's to find out. */
  private async handleNoteGone(): Promise<void> {
    const p = this.persistence;
    if (!this.offline || !p || p.isKilled || this.goneHandled) return;
    this.goneHandled = true;
    const { unsent } = p;
    const part = await lossPart().catch(() => null);
    if (part) return part.noteGone(this, unsent);
    // The server refused the note already: off the screen, asked again.
    if (unsent || p.unsent) await p.flush();
    if (this.isWiped) return;
    globalThis.dispatchEvent?.(new Event('part-missing')); // reload-offer.ts
    await this.withhold({});
  }

  /** Maybe hidden from this account: not offered, not dropped. What is typed
   *  from here on is still stored (or held, asked again by `settle`). */
  async withhold(unsure?: { behind?: boolean; asked?: boolean }): Promise<void> {
    this.goneUnknown = true;
    this.hide(te.session.withheld);
    try {
      await this.offline?.onWithheld?.(unsure);
    } catch (e) {
      console.warn('editor: withheld note not marked', e);
    }
  }

  /** Close 4410: drop the replica (and the in-memory text), no copy. */
  private async handleAccessLost(): Promise<void> {
    const off = this.offline;
    const p = this.persistence;
    this.goneHandled = true;
    if (p && !p.isKilled) await p.discardStored();
    else if (off) await off.store.deleteReplica(off.key);
    if (off) await off.onAccessLost?.();
    this.unsent = false;
    // The view hides the body when this is set (the doc itself is left
    // alone: a local delete could reach other tabs through y-websocket's
    // BroadcastChannel).
    this.accessLost = true;
    this.updatePending();
  }

  /** Confirm that the server's state vector covers our local edits. */
  private scheduleConfirm(delay?: number): void {
    if (!this.offline || this.destroyed) return;
    const now = Date.now();
    if (this.confirmTimer) clearTimeout(this.confirmTimer);
    else this.confirmBy = now + CONFIRM_MAX_MS;
    this.confirmTimer = setTimeout(() => {
      this.confirmTimer = null;
      void this.confirmNow();
    }, Math.max(0, Math.min(delay ?? this.offline.confirmDelayMs ?? 1500, this.confirmBy - now)));
  }

  /** Visible for tests. */
  async confirmNow(): Promise<boolean> {
    const off = this.offline;
    const p = this.persistence;
    if (!off || !p || this.destroyed || !p.unsent) return true;
    if (!(this.status === 'connected' && this.liveSynced)) return false;
    // Only what was typed before the question can be missing from the answer.
    const asked = Y.decodeStateVector(Y.encodeStateVector(this.ydoc));
    let sv: StateVector | null = null;
    const late = setTimeout(() => {
      this.confirmStuck = true;
      this.updatePending();
    }, ANSWER_MS);
    try {
      sv = probeSV(await off.probe(false));
    } catch (e) {
      // Retried below. An error of the server itself is an answer: it can't
      // say that it has the edits (it does so while they are not stored).
      if (e instanceof ApiError && e.status >= 500) this.confirmStuck = true;
    } finally {
      clearTimeout(late);
    }
    if (this.destroyed) return false;
    if (sv) p.acknowledge(sv);
    if (!p.unsent) {
      this.updatePending(); // forgets the failures
      return true;
    }
    if (sv && !hasUnsent(asked, p.localClients, p.ackSV)) {
      // It has all we asked about; the rest was typed since.
      this.confirmFailures = 0;
      this.confirmStuck = false;
      this.stall = null;
      this.updatePending();
      this.scheduleConfirm();
      return false;
    }
    // The server may not have applied our Step2/updates yet.
    this.confirmFailures++;
    if (this.confirmFailures >= 3) this.confirmStuck = true;
    this.updatePending();
    if (!(this.status === 'connected' && this.liveSynced)) return false; // the next handshake asks again
    if (sv && this.stalled(sv) && this.canRejoin && Date.now() >= this.rejoinAt) this.rejoinSocket();
    else this.scheduleConfirm(1000 * this.confirmFailures);
    return false;
  }

  /** The server has been answering without what it was sent. A probe that
   *  fails says nothing about that, nor does a long text still on its way. */
  private stalled(sv: StateVector): boolean {
    const p = this.persistence!;
    const now = Date.now();
    const has = svToRecord(sv);
    const had = [...p.localClients].map((c) => has[String(c)] ?? 0).join();
    const sending = (this.provider as { ws?: { bufferedAmount?: number } | null }).ws?.bufferedAmount ?? 0;
    if (sending > 0) this.stall = null;
    else if (this.stall?.had !== had) this.stall = { had, since: now, times: 1 };
    else this.stall.times++;
    return !!this.stall && this.stall.times >= 3 && now - this.stall.since >= STALL_MS;
  }

  /** Not without a `crdt_epoch`: the gate before the dial then goes by the
   *  state vectors, and a dropped edit that came here from another tab looks
   *  like another history. It would end in a conflict copy (lib/lineage.ts). */
  private get canRejoin(): boolean {
    return !!this.persistence?.lineage.epoch && !!this.provider.connect;
  }

  /** Closes the socket and joins again with the same doc: Step1/Step2 carry
   *  whatever the server lacks (CRDT protocol §5). Still `pending` until the
   *  server has it. */
  private rejoinSocket(): void {
    const { provider } = this;
    const now = Date.now();
    if (now > this.rejoinAt + REJOIN_CALM_MS) this.rejoins = 0;
    this.rejoinAt = now + backoffMs(REJOIN_MS, this.rejoins++, REJOIN_MAX_MS);
    this.stall = null;
    this.confirmFailures = 0;
    try { provider.disconnect(); } catch {}
    try { provider.connect?.(); } catch {}
  }

  updatePending(): void {
    if (!this.offline || this.destroyed) return;
    const live = this.status === 'connected' && this.liveSynced;
    // A new socket is no proof: `pending` until the server says it has them.
    if (!live) this.confirmStuck = true;
    this.pending = this.unsent && this.confirmStuck;
    if (!this.unsent) {
      this.confirmFailures = 0;
      this.confirmStuck = false;
      this.stall = null;
    }
  }

  /** 1008: stop y-websocket's short backoff, wait 30–60 s, retry. */
  private backOffTooMany(): void {
    this.lastError = tooManyNotice();
    this.dialLater(tooManyBackoffMs(this.tooManyAttempts++));
  }

  /** The network is back: that was why the sockets dropped. */
  private readonly onOnline = () => {
    if (!this.waitsOnDrop) return;
    this.redials = 0;
    this.dialLater(0);
  };

  /** Takes the next dial out of y-websocket's hands. */
  private dialLater(delay: number, onDrop = false): void {
    this.status = 'disconnected';
    try { this.provider.disconnect(); } catch {}
    this.openedThisAttempt = false;
    this.clearRedial();
    this.waitsOnDrop = onDrop;
    this.redialTimer = setTimeout(() => {
      this.status = 'connecting';
      try { this.provider.connect?.(); } catch {}
    }, delay);
  }

  private clearRedial(): void {
    clearTimeout(this.redialTimer);
    this.waitsOnDrop = false;
  }

  stop(reason: string): void {
    this.stopped = true;
    this.clearRedial();
    this.lastError = reason;
    this.status = 'closed';
    this.updatePending(); // what is unsent will not be confirmed here
    // disconnect() flips shouldConnect=false, so y-websocket's pending
    // backoff timer will not open a new socket.
    try { this.provider.disconnect(); } catch {}
  }

  /** The sign-in ended. The doc stays; when the same account signs in again
   *  the session dials with its new token and the edits go out. */
  private stopAuth(): void {
    const dead = this.getToken();
    this.stop(FATAL_CLOSE_CODES[AUTH_CLOSE_CODE]);
    this.authTimer ??= setInterval(() => {
      const t = this.getToken();
      if (!t || t === dead || this.persistence?.isKilled) return;
      this.clearAuthTimer();
      this.stopped = false;
      this.lastError = null;
      this.authRetryUsed = false;
      this.failedAttempts = 0;
      this.status = 'connecting';
      try { this.provider.connect?.(); } catch {}
    }, 1000);
    this.opts.onAuthFailure?.();
  }

  private clearAuthTimer(): void {
    if (this.authTimer) clearInterval(this.authTimer);
    this.authTimer = null;
  }

  private async maybeProbeAuth(): Promise<void> {
    if (this.probing) return;
    this.probing = true;
    try {
      const res = await this.opts.probeAuth();
      if (this.destroyed || this.stopped) return;
      if (res === 'unauthorized') {
        this.stopAuth();
      } else if (res === 'ok' && this.failedAttempts >= this.opts.probeAfterFailures) {
        // Session is valid but the upgrade keeps failing (403 on
        // note.edit, server down, ...). Keep retrying with backoff but
        // tell the user.
        this.lastError = te.session.unreachable;
      }
    } finally {
      this.probing = false;
    }
  }
}

function collectPeers(awareness: Awareness): Peer[] {
  const out: Peer[] = [];
  const localID = awareness.clientID;
  awareness.getStates().forEach((state, clientID) => {
    if (clientID === localID || out.length >= MAX_NAMES) return;
    const user = (state as { user?: { name?: unknown; color?: unknown } }).user;
    if (!user) return;
    out.push({ clientID, name: peerName(user.name, 'guest'), color: safeColor(user.color, '#888888') });
  });
  return out;
}

function scopeOf(k: ReplicaKey): string {
  return scopeKey(k.origin, k.userID);
}
