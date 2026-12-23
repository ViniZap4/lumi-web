// A note's room without its text (docs/CRDT-CLIENT-PROTOCOL.md §4.5): who is
// there, for a view that shows other notes than the one whose room it is in (a
// project's board). It has no Y.Doc, so it cannot write: it answers no
// handshake, sends no update and keeps no replica. Only awareness frames go
// out, and with a read ticket not even those say anything.
//
// The socket follows the rules of the editor session (editor-session.svelte.ts):
// a new single-use ticket per dial, the same final close codes, one retry after
// a 4401, a long wait after "too many sockets", a growing one after a refusal.

import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness';
import { ApiError, type SessionUser } from './types.ts';
import { serverAllowed } from './fixed-server.ts';
import { wsBase } from './serverurl.ts';
import { WsTicketAuth, createTicketSocketClass, type WsTicket } from './ws-ticket.ts';
import { pickColor, publicName } from './presence-user.ts';
import { presenceSelf } from './presence-self.ts';

/** `[1, varint length, awareness update]`; every other first byte is of the
 *  note's text or a question, and is not for this room. */
const MSG_AWARENESS = 1;
const MSG_QUERY = 3;
/** Nobody can come back from these (protocol §5). */
const FINAL: ReadonlySet<number> = new Set([4401, 4403, 4404, 4410]);
/** The network, a page that goes, a server that restarts or rebuilds the note. */
const PLAIN: ReadonlySet<number> = new Set([1000, 1001, 1005, 1006, 1012]);
const TOO_MANY = 1008;
/** The server pings well within this; silence means the line is dead. */
const SILENCE_MS = 30_000;
const CALM_MS = 60_000;

export function awarenessFrame(update: Uint8Array): Uint8Array<ArrayBuffer> {
  const head = [MSG_AWARENESS];
  let n = update.length;
  for (; n > 127; n = Math.floor(n / 128)) head.push((n % 128) | 128);
  head.push(n);
  const out = new Uint8Array(head.length + update.length);
  out.set(head);
  out.set(update, head.length);
  return out;
}

export function awarenessOf(frame: Uint8Array): Uint8Array | null {
  if (frame[0] !== MSG_AWARENESS) return null;
  let n = 0;
  let i = 1;
  for (let m = 1; i < 6; m *= 128) {
    const b = frame[i++] ?? 0;
    n += (b & 127) * m;
    if (b < 128) return i + n <= frame.length ? frame.subarray(i, i + n) : null;
  }
  return null;
}

export interface PresenceRoomOptions {
  serverUrl: string;
  vaultID: string;
  noteID: string;
  user: SessionUser;
  /** May only read the note: sees the others, says nothing. */
  readOnly: boolean;
  fetchTicket: () => Promise<WsTicket>;
  getToken: () => string | null;
  probeAuth?: () => Promise<'ok' | 'unauthorized' | 'unknown'>;
  onAuthFailure?: () => void;
  WebSocketImpl?: typeof WebSocket;
  random?: () => number;
}

export class PresenceRoom {
  readonly awareness: Awareness;
  readonly readOnly: boolean;
  /** Closed for good: the server said no, or `destroy()`. */
  stopped = false;
  private ws: WebSocket | null = null;
  private readonly Socket: typeof WebSocket;
  private readonly url: string;
  private readonly auth: WsTicketAuth;
  private readonly rand: () => number;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private watch: ReturnType<typeof setInterval>;
  private heard = 0;
  private openedAt = 0;
  private failed = 0;
  private refused = 0;
  private crowded = 0;
  private retried = false;

  constructor(private readonly o: PresenceRoomOptions) {
    if (!serverAllowed(o.serverUrl)) throw new ApiError(0, { error: 'other_server' });
    this.readOnly = o.readOnly;
    this.rand = o.random ?? Math.random;
    this.url = `${wsBase(o.serverUrl)}/api/vaults/${o.vaultID}/notes/${encodeURIComponent(o.noteID)}/sync`;
    this.auth = new WsTicketAuth(o.fetchTicket, o.getToken);
    this.Socket = createTicketSocketClass(() => this.auth.params(), o.WebSocketImpl);
    // Awareness wants a Y.Doc for its client id and its `destroy` event only.
    const clientID = crypto.getRandomValues(new Uint32Array(1))[0]!;
    this.awareness = new Awareness({ clientID, on() {} } as unknown as ConstructorParameters<typeof Awareness>[0]);
    if (o.readOnly) this.awareness.setLocalState(null);
    else {
      const color = pickColor(o.user.username);
      const user = { name: publicName(o.user), color, colorLight: color + '33' };
      this.awareness.setLocalState({ user });
      void presenceSelf(o.user.id, o.vaultID, o.noteID).then((self) => {
        if (self && !this.stopped) this.awareness.setLocalStateField('user', { ...user, self });
      });
    }
    this.awareness.on('update', this.onUpdate);
    this.watch = setInterval(() => {
      if (this.ws?.readyState === 1 && Date.now() - this.heard > SILENCE_MS) this.ws.close();
    }, 5000);
    this.dial();
  }

  private readonly onUpdate = ({ added, updated, removed }: Record<'added' | 'updated' | 'removed', number[]>): void => {
    // Only what this window says about itself, also again when it was said to
    // have left; never the others' states.
    const me = this.awareness.clientID;
    if ([...added, ...updated, ...removed].includes(me)) this.say();
  };

  private say(): void {
    if (this.readOnly || this.ws?.readyState !== 1) return;
    this.ws.send(awarenessFrame(encodeAwarenessUpdate(this.awareness, [this.awareness.clientID])));
  }

  private dial(): void {
    this.timer = null;
    if (this.stopped) return;
    const ws = (this.ws = new this.Socket(this.url));
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => {
      this.heard = this.openedAt = Date.now();
      this.failed = 0;
      this.say();
      ws.send(new Uint8Array([MSG_QUERY]));
    };
    ws.onmessage = (ev) => {
      this.heard = Date.now();
      // Anything the server says proves the ticket was good.
      this.retried = false;
      this.crowded = 0;
      try {
        const update = awarenessOf(new Uint8Array(ev.data as ArrayBuffer));
        if (update) applyAwarenessUpdate(this.awareness, update, this);
      } catch {
        /* a malformed frame: the next one is read */
      }
    };
    ws.onclose = (ev) => {
      if (this.ws === ws) this.closed(ev.code);
    };
  }

  private closed(code: number): void {
    const opened = this.openedAt;
    this.ws = null;
    this.openedAt = 0;
    this.forget();
    if (this.stopped) return;
    let wait: number;
    if (code === 4401 && this.auth.mode === 'ticket' && !this.retried) {
      this.retried = true;
      wait = 100;
    } else if (FINAL.has(code)) {
      this.stop();
      if (code === 4401) this.o.onAuthFailure?.();
      return;
    } else if (code === TOO_MANY) wait = (this.crowded++ ? 60_000 : 30_000) + this.rand() * 5000;
    else if (opened && !PLAIN.has(code)) {
      if (Date.now() - opened >= CALM_MS) this.refused = 0;
      wait = Math.min(1000 * 2 ** this.refused++, 60_000) * (0.8 + 0.4 * this.rand());
    } else {
      if (!opened && ++this.failed === 2) void this.probe();
      wait = Math.min(100 * 2 ** this.failed, 2500) * (0.8 + 0.4 * this.rand());
    }
    this.timer = setTimeout(() => this.dial(), wait);
  }

  /** A browser can't tell a refused upgrade from a network that is down. */
  private async probe(): Promise<void> {
    if ((await this.o.probeAuth?.()) !== 'unauthorized' || this.stopped) return;
    this.stop();
    this.o.onAuthFailure?.();
  }

  /** Nobody is seen while the line is down. Their clocks go too, or the state
   *  they still have would be ignored until they move; ours goes up twice: the
   *  server announced that we left with a clock one above our last one. */
  private forget(): void {
    const a = this.awareness;
    removeAwarenessStates(a, [...a.getStates().keys()].filter((id) => id !== a.clientID), this);
    for (const id of [...a.meta.keys()]) if (id !== a.clientID) a.meta.delete(id);
    const me = a.getLocalState();
    if (!me) return;
    a.setLocalState(me);
    a.setLocalState(me);
  }

  private stop(): void {
    this.stopped = true;
    clearInterval(this.watch);
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  destroy(): void {
    if (this.stopped && !this.ws) return this.awareness.destroy();
    // The others hear it at once instead of when the socket is noticed gone.
    if (this.awareness.getLocalState()) this.awareness.setLocalState(null);
    this.stop();
    const ws = this.ws;
    this.ws = null;
    ws?.close();
    this.awareness.off('update', this.onUpdate);
    this.awareness.destroy();
  }
}
