// Shared live sessions for panes (SPEC-PARTE2 §3: "Each pane has its
// own live session. Two panes on the same note share one session/doc").
//
// Reference counted per (vault, note). A session that stopped, hit a
// lineage conflict or was destroyed is never handed out again: the next
// `acquire` builds a fresh one. `release(s, { defer })` keeps the last
// reference alive for a short grace so a pane hand-off (close a split,
// promote a pane) can pick the session up without reconnecting.
//
// Nothing typed is lost (LUMI-363): a session whose last reference goes
// while `atRisk` (its unsent text exists in this tab's memory only) is HELD,
// whatever closed the pane: a book switch, an account switch, a sign-in that
// expired. It keeps its own account and socket until the server confirms the
// edits or the device stores them. When the server refused for good, the text
// is handed over for download (`rescue`) instead.

export interface PooledSession {
  vaultID: string;
  noteID: string;
  destroy(): void;
  readonly isDestroyed: boolean;
  stopped?: boolean;
  lineageConflict?: unknown;
  /** Unsent edits that are neither on the server nor stored on this device. */
  readonly atRisk?: boolean;
  /** Stored, but the live socket is about to confirm: worth a short wait. */
  readonly settling?: boolean;
  /** Push towards safety (store, confirm). */
  settle?(): Promise<unknown>;
  /** The server refused for good: hand the text over. False = still waiting. */
  rescue?(): boolean;
}

/** How often a held session is checked, and how long one that is only
 *  `settling` (the text is already stored) may stay. */
export const HOLD_TICK_MS = 1000;
const SETTLE_TICKS = 10;

export const RELEASE_GRACE_MS = 1500;

export class SessionPool<S extends PooledSession> {
  private refs = new Map<S, number>();
  private timers = new Map<S, ReturnType<typeof setTimeout>>();
  /** Held sessions whose text only this tab knows changed (the account
   *  switcher's "edições a enviar"). */
  onheld: ((held: S[]) => void) | null = null;
  private held = new Set<S>();

  private setHeld(s: S, on: boolean): void {
    if (this.held.has(s) === on) return;
    if (on) this.held.add(s);
    else this.held.delete(s);
    this.onheld?.([...this.held]);
  }

  constructor(private grace = RELEASE_GRACE_MS) {}

  private key(v: string, n: string): string {
    return v + '\u0000' + n;
  }

  private usable(s: S): boolean {
    return !s.isDestroyed && !s.stopped && !s.lineageConflict;
  }

  /** A live session for the note, if any (no reference taken). */
  peek(vaultID: string, noteID: string): S | null {
    const k = this.key(vaultID, noteID);
    for (const s of this.refs.keys()) if (this.key(s.vaultID, s.noteID) === k && this.usable(s)) return s;
    return null;
  }

  /** Take a reference on the live session, building one when needed. */
  acquire(vaultID: string, noteID: string, create: () => S): S {
    let s = this.peek(vaultID, noteID);
    if (!s) {
      s = create();
      this.refs.set(s, 0);
    }
    const t = this.timers.get(s);
    if (t) {
      clearTimeout(t);
      this.timers.delete(s);
    }
    this.setHeld(s, false);
    this.refs.set(s, (this.refs.get(s) ?? 0) + 1);
    return s;
  }

  /** Register a session built elsewhere with one reference. */
  adopt(s: S): S {
    this.refs.set(s, (this.refs.get(s) ?? 0) + 1);
    return s;
  }

  refCount(s: S): number {
    return this.refs.get(s) ?? 0;
  }

  /** Drop a reference; the last one destroys the session (after the
   *  grace when `defer`). Unknown sessions are destroyed directly. */
  release(s: S | null | undefined, o: { defer?: boolean } = {}): void {
    if (!s) return;
    const n = this.refs.get(s);
    if (n == null) {
      s.destroy();
      return;
    }
    if (n > 1) {
      this.refs.set(s, n - 1);
      return;
    }
    this.refs.set(s, 0);
    let ticks = 0;
    const kill = () => {
      this.timers.delete(s);
      if ((this.refs.get(s) ?? 0) > 0) return;
      if (!s.isDestroyed && (s.atRisk ? !s.rescue?.() : s.settling && ticks < SETTLE_TICKS)) {
        // Held: the next `acquire` of the note finds it.
        ticks++;
        this.setHeld(s, !!s.atRisk);
        this.timers.set(s, setTimeout(kill, HOLD_TICK_MS));
        void s.settle?.();
        return;
      }
      this.refs.delete(s);
      this.setHeld(s, false);
      s.destroy();
    };
    if (o.defer && this.usable(s)) this.timers.set(s, setTimeout(kill, this.grace));
    else kill();
  }

  /** Some session, open or held, has text only this tab knows. */
  get atRisk(): boolean {
    for (const s of this.refs.keys()) if (s.atRisk) return true;
    return false;
  }

  /** Destroy everything (view teardown in tests). */
  clear(): void {
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
    for (const s of this.refs.keys()) {
      try { s.destroy(); } catch { /* ignore */ }
    }
    this.refs.clear();
  }
}
