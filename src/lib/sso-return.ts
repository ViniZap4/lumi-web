// The browser came back from an identity provider (SPEC-ENTERPRISE §9.3):
// the URL fragment holds `#sso=<code>`, `#sso_error=<code>`, `#sso_mfa=<t>` or a pending
// link/factor step. Lazy: App imports this only when the fragment starts
// with `#sso`. The fragment is cleared before anything else runs.

import { auth } from './auth.svelte.ts';
import { ApiError } from './types.ts';
import { serverAllowed } from './fixed-server.ts';
import { confirmSsoPending, describe, redeemSso } from './auth-second.ts';
import { accounts } from './accounts.svelte.ts';
import { uiState } from './uistate.svelte.ts';
import { clearFragment, parseSsoFragment, peekPending, takePending, type PendingSso } from './sso.ts';
import { ssoNotice } from './sso-notice.svelte.ts';
import { rememberProvider } from './sso-used.ts';

function used(p: PendingSso): void {
  // "Manter conectado" off: nothing of the sign-in stays on the device.
  if (p.name && p.remember) rememberProvider(p.serverUrl, { id: p.provider, display_name: p.name });
}

/** Returns true when the fragment was an SSO result (handled). */
export async function handleSsoReturn(hash: string, deps: { storage?: Storage } = {}): Promise<boolean> {
  const f = parseSsoFragment(hash);
  if (!f) return false;
  clearFragment();
  const storage = deps.storage ?? sessionStorage;
  const fail = (code: string | ApiError) => {
    auth.lastError = describe(code);
    if (accounts.list.length > 0) uiState.openAddServer();
  };
  // A sign-in started for another server, before this lumi was fixed to its own.
  const begun = peekPending(storage);
  if (begun && !serverAllowed(begun.serverUrl)) {
    takePending(storage);
    fail(new ApiError(0, { error: 'other_server' }));
    return true;
  }
  switch (f.kind) {
    case 'linked':
      return true;
    case 'error': {
      const mine = takePending(storage);
      if (f.code === 'sso_request_pending') {
        // Only for a sign-in that began here: a link alone must not say that a request was sent.
        if (!mine) {
          fail('sso_handoff_lost');
          return true;
        }
        ssoNotice.waiting = true;
        if (accounts.list.length > 0) uiState.openAddServer();
        return true;
      }
      fail(f.code);
      return true;
    }
    case 'pending': {
      const p = peekPending(storage);
      if (!p) {
        fail('sso_handoff_lost');
        return true;
      }
      auth.ssoPending = { code: f.code, need: f.need, serverUrl: p.serverUrl, ...(p.name ? { provider: p.name } : {}) };
      if (accounts.list.length > 0) uiState.openAddServer();
      return true;
    }
    case 'mfa': {
      // An account with a lumi factor: the login view asks for the code;
      // POST /api/auth/sso/mfa answers a handoff redeemed with the verifier.
      const p = peekPending(storage);
      if (!p) {
        fail('sso_handoff_lost');
        return true;
      }
      auth.ssoPending = { code: f.code, need: 'mfa', serverUrl: p.serverUrl, methods: f.methods };
      if (accounts.list.length > 0) uiState.openAddServer();
      return true;
    }
    case 'code': {
      const p = takePending(storage);
      if (!p) {
        fail('sso_handoff_lost');
        return true;
      }
      try {
        await redeemSso(p, f.code);
        used(p);
        uiState.closeAccountModal();
      } catch {
        if (accounts.list.length > 0) uiState.openAddServer();
      }
      return true;
    }
  }
}

/** Finish a pending link / factor step from the login view. */
export async function finishSsoPending(input: { username?: string; password?: string; method?: 'totp' | 'recovery'; code?: string }, storage: Storage = sessionStorage): Promise<string> {
  const pend = auth.ssoPending;
  const p = peekPending(storage);
  if (!pend || !p) {
    auth.ssoPending = null;
    auth.lastError = describe('sso_handoff_lost');
    throw new Error('sso_handoff_lost');
  }
  let key: string;
  try {
    key = await confirmSsoPending({ serverUrl: p.serverUrl, remember: p.remember, publicKey: p.publicKey, verifier: p.verifier }, pend.code, pend.need, input);
  } catch (e) {
    // A wrong code may be retried; a dead, used or rate-limited token
    // cannot: back to the login screen with the message (auth.lastError).
    if (pend.need === 'mfa' && !(e instanceof ApiError && e.code === 'invalid_code')) {
      takePending(storage);
      auth.ssoPending = null;
      throw new Error('sso_mfa_ended');
    }
    throw e;
  }
  used(p);
  takePending(storage);
  auth.ssoPending = null;
  return key;
}
