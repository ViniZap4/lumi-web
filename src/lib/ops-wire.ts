// Wire types of the operations executor (SPEC-OPS §10, §12;
// server/docs/OPS.md) and the ULID idempotency keys. Dependency-free:
// api.ts imports it, the planners never do.

/** One op of a request (§10.1). Multi-note ops name their notes in args. */
export interface OpCallWire {
  op: string;
  note?: string;
  epoch?: string;
  args?: unknown;
}

export interface OpsRequestBody {
  idempotency_key: string;
  dry_run?: boolean;
  include_edits?: boolean;
  /** ctx.link_style for planners that write links (card.promote): the
   *  client's "Formato dos links" (lumi-ops/1 1.1.0). */
  link_style?: 'markdown' | 'wiki';
  ops: OpCallWire[];
}

/** A per-op error inside `results` (§10.3). */
export interface OpErrorWire {
  code: string;
  message_pt: string;
  details?: Record<string, unknown>;
}

export interface OpWireEdit {
  from: number;
  to: number;
  insert: string;
}

export interface OpStepWire {
  note: string;
  id?: string;
  create?: boolean;
  kind?: string;
  crdt_epoch?: string;
  edits?: OpWireEdit[];
  inverse?: OpWireEdit[];
}

/** One op's outcome (§10.3). */
export interface OpResultWire {
  ok: boolean;
  op: string;
  note?: string;
  result?: unknown;
  crdt_epoch?: string;
  state_vector?: string;
  edits?: OpWireEdit[];
  inverse?: OpWireEdit[];
  steps?: OpStepWire[];
  error?: OpErrorWire;
}

/** The executor's answer: 200 (all ok) or 207 (some ok); a whole-request
 *  failure is thrown as an ApiError whose body is the flat envelope
 *  `{error, message_pt, details, results}`. `partial` is true on 207. */
export interface OpsResponse {
  /** An earlier try of this request may have run (api.ts `retrying`). */
  replay?: boolean;
  changeset_id?: string;
  /** On a revert: the changeset it undid. */
  reverted?: string;
  dry_run?: boolean;
  results: OpResultWire[];
  partial: boolean;
}

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** A ULID (26 Crockford base-32 chars: 48-bit ms time + 80 random bits).
 *  One per user action: retries of that action reuse it (§10.4). */
export function ulid(now: number = Date.now(), rand: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  let t = Math.max(0, Math.floor(now));
  let time = '';
  for (let i = 0; i < 10; i++) {
    time = CROCKFORD[t % 32] + time;
    t = Math.floor(t / 32);
  }
  const bytes = rand(10);
  // 80 bits → 16 chars of 5 bits
  let bits = 0;
  let acc = 0;
  let out = '';
  for (const b of bytes) {
    acc = (acc << 8) | b;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += CROCKFORD[(acc >> bits) & 31];
    }
    acc &= (1 << bits) - 1;
  }
  return time + out;
}
