// Text written offline and sent later (comments, captures): when an answer
// is about the text itself. Everything else (no connection, signed out, too
// many requests, a server in trouble, a proxy's page) says "not now": the
// text waits.

import { ApiError } from './types.ts';

const LATER_STATUS = [401, 408, 423, 425, 429];
/** About the session or the server, whatever the status. */
const LATER_CODE = ['unauthorized', 'token_expired', 'mfa_enrolment_required', 'mfa_required', 'session_required', 'password_required', 'rate_limited', 'internal', 'crdt_unavailable'];

/** The server read this request and will not take it, now or later. */
export function refused(e: unknown): boolean {
  if (!(e instanceof ApiError) || e.status < 400 || e.status >= 500 || LATER_STATUS.includes(e.status)) return false;
  // No JSON: something in between answered, not the server. Except that the
  // text is too big for it, which does not change.
  if (e.code === 'unknown') return e.status === 413;
  // The same request is still running (another tab sent it first).
  if (e.code === 'conflict' && /still running/.test(String(e.body.details?.reason ?? ''))) return false;
  return refusedCode(e.code);
}

/** The same, for an operation that failed inside an accepted request. */
export const refusedCode = (code: string | undefined): boolean => !!code && !LATER_CODE.includes(code);
