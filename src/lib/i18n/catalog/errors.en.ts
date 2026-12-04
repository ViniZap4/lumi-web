import type { Catalog } from '../core.svelte.ts';
import type { messages } from './errors.ts';

export default {
  code: {
    invalid_credentials: 'Wrong username or password.',
    registration_closed: 'This server does not accept sign-ups. Ask an administrator for an invite.',
    consent_required: 'You need to accept the Terms of Use and the Privacy Policy.',
    username_taken: 'That username is already taken.',
    validation_failed: 'The form has invalid fields.',
    rate_limited: 'Too many attempts. Wait a moment and try again.',
    session_expired: 'Your session expired. Sign in again.',
    invite_expired: 'This invite expired. Ask for a new one.',
    invite_revoked: 'This invite was revoked.',
    invite_exhausted: 'This invite was already used.',
    invite_invalid: 'This invite link is invalid.',
    network_error: 'Could not reach the server.',
    invalid_json: 'Invalid JSON response.',
    no_account: 'No account on this device is linked to this book.',
    sign_in_first: 'Sign in to an account first.',
    forbidden: 'You don’t have permission for that action.',
    capability_missing: 'Missing permission: {capability}',
    federation_conflict: 'That federation link was already revoked.',
    federation_join_forbidden: 'You don’t have permission to join federations on this server.',
    stale_address: 'The note changed since then: nothing was undone.',
  },
  locked: 'Account locked — try again in {min} min',
  lockedLater: 'Account locked — try again later.',
  unknown: 'Unknown error.',
} satisfies Catalog<typeof messages>;
