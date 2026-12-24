// Server error codes → localized copy (i18n, 2026-12-04). The codes
// stay untranslated on the wire and in logs; only what the user reads
// goes through the catalog. A code without a mapping falls back to the
// server's own detail, or to a plain sentence with the code after it.

import { ApiError } from './types.ts';
import { fmt } from './i18n/core.svelte.ts';
import te from './i18n/catalog/errors.ts';
import tf from './i18n/catalog/fixedServer.ts';
import { SERVER_LOCKED } from './fixed-server.ts';

/** 423 account_locked (the password was right, the account is locked
 *  after too many wrong ones): whole minutes, rounded up, at least 1. */
export function lockedMessage(retryAfterSeconds: number | undefined): string {
  if (retryAfterSeconds == null || !Number.isFinite(retryAfterSeconds)) return te.lockedLater;
  return fmt(te.locked, { min: Math.max(1, Math.ceil(retryAfterSeconds / 60)) });
}

/** The localized message of a known server code, or null. */
export function codeMessage(err: ApiError): string | null {
  const c = te.code;
  switch (err.code) {
    case 'invalid_credentials':
    case 'registration_closed':
    case 'consent_required':
    case 'username_taken':
    case 'rate_limited':
    case 'invite_expired':
    case 'invite_revoked':
    case 'invite_exhausted':
    case 'network_error':
    case 'no_answer':
    case 'invalid_json':
    case 'no_account':
    case 'forbidden':
    case 'stale_address':
    case 'folder_declassify':
    case 'folder_denied':
    case 'folder_has_files':
    case 'rule_exists':
    case 'folder_conflict':
    case 'invalid_folder':
    case 'folder_nothing':
    case 'org_mismatch':
    case 'trust_required':
    case 'id_retired':
    case 'update_refused':
      return c[err.code];
    case 'validation_failed':
    case 'validation':
      return err.detail ?? c.validation_failed;
    case 'account_locked':
      return lockedMessage(err.retryAfter);
    case 'token_expired':
    case 'unauthorized':
      return c.session_expired;
    case 'missing_token':
    case 'token_invalid':
      return c.invite_invalid;
    case 'capability_missing':
      return err.capability ? fmt(c.capability_missing, { capability: err.capability }) : c.forbidden;
    case 'other_server':
      return SERVER_LOCKED ? tf.otherServer : null;
    default:
      return null;
  }
}

/** Any thrown value → one line for the user. */
export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return codeMessage(err) ?? err.detail ?? fmt(te.unmapped, { code: err.code });
  if (err instanceof Error) return err.message;
  return te.unknown;
}
