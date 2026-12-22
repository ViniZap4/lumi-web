// Text written offline and sent later (comments, captures): when an answer
// is about the text itself. Everything else (no connection, signed out, too
// many requests, a server in trouble, a proxy's page) says "not now": the
// text waits.

import { ApiError } from './types.ts';

const LATER_STATUS = [401, 408, 423, 425, 429];
/** About the session or the server, whatever the status. */
const LATER_CODE = ['unauthorized', 'token_expired', 'mfa_enrolment_required', 'mfa_required', 'session_required', 'password_required', 'rate_limited', 'internal', 'crdt_unavailable'];

/** The answer behind an error a view shows (projects2/p2api.ts). */
const answer = (e: unknown): unknown => ((e as Error | null)?.cause instanceof Error ? (e as Error).cause : e);
/** The same request is still running (another tab sent it first). */
const running = (e: ApiError): boolean => e.code === 'conflict' && /still running/.test(String(e.body.details?.reason ?? ''));

/** The server read this request and will not take it, now or later. */
export function refused(err: unknown): boolean {
  const e = answer(err);
  if (!(e instanceof ApiError) || e.status < 400 || e.status >= 500 || LATER_STATUS.includes(e.status)) return false;
  // No JSON: something in between answered, not the server. Except that the
  // text is too big for it, which does not change.
  if (e.code === 'unknown') return e.status === 413;
  if (running(e) || keyUsed(e)) return false;
  return refusedCode(e.code);
}

/** The same, for an operation that failed inside an accepted request. */
export const refusedCode = (code: string | undefined): boolean => !!code && !LATER_CODE.includes(code);

/** The server has seen this key with another request: it may have run. */
export const keyUsed = (err: unknown): boolean => {
  const e = answer(err);
  return e instanceof ApiError && e.code === 'idempotency_mismatch';
};

/** It did not run: it never left here (no account, a server known to be
 *  out of reach), or the server turned it away. Anything else may have run,
 *  with only the answer lost; so may what was sent before a `replay`, whose
 *  refusal is about now (the note may be out of sight since). */
export function neverRan(err: unknown): boolean {
  const e = answer(err);
  if (!(e instanceof ApiError) || e.replay) return false;
  if (e.status === 0) return e.code !== 'network_error';
  return e.status === 413 || (e.status >= 400 && e.status < 500 && e.status !== 408 && e.code !== 'unknown' && !running(e) && !keyUsed(e));
}

/** The server answers, and fails on this very request (or hangs on it). A
 *  proxy that finds no server says nothing about the text. */
export function serverFails(err: unknown): boolean {
  const e = answer(err);
  return (e instanceof ApiError && e.status >= 500 && e.code !== 'unknown') || (e as Error | null)?.name === 'AbortError';
}
