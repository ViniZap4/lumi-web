// Text written offline and sent later (comments, captures): when an answer
// is about the text itself. Everything else (no connection, signed out, too
// many requests, a server in trouble) says "not now": the text waits.

import { ApiError } from './types.ts';

const LATER_STATUS = [401, 408, 425, 429];
const LATER_CODE = ['unauthorized', 'token_expired', 'rate_limited', 'internal', 'crdt_unavailable'];

/** The server read this request and will not take it, now or later. */
export function refused(e: unknown): boolean {
  if (!(e instanceof ApiError) || e.status < 400 || e.status >= 500 || LATER_STATUS.includes(e.status)) return false;
  // The same request is still running (another tab sent it first).
  if (e.code === 'conflict' && /still running/.test(String(e.body.details?.reason ?? ''))) return false;
  return refusedCode(e.code);
}

/** The same, for an operation that failed inside an accepted request. */
export const refusedCode = (code: string | undefined): boolean => !!code && !LATER_CODE.includes(code);
