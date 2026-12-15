// The browser came back from an identity provider (SPEC-ENTERPRISE §9.3):
// the URL fragment holds `#sso=<code>`, `#sso_error=<code>` or a pending
// link/factor step. Lazy: App imports this only when the fragment starts
// with `#sso`. The fragment is cleared before anything else runs.

import { auth } from './auth.svelte.ts';
import { confirmSsoPending, describe, redeemSso } from './auth-second.ts';
import { accounts } from './accounts.svelte.ts';
import { uiState } from './uistate.svelte.ts';
import { clearFragment, parseSsoFragment, peekPending, takePending } from './sso.ts';

/** Returns true when the fragment was an SSO result (handled). */
export async function handleSsoReturn(hash: string, deps: { storage?: Storage } = {}): Promise<boolean> {
  const f = parseSsoFragment(hash);
  if (!f) return false;
  clearFragment();
  const storage = deps.storage ?? sessionStorage;
  const fail = (code: string) => {
    auth.lastError = describe(code);
    if (accounts.list.length > 0) uiState.openAddServer();
  };
  switch (f.kind) {
    case 'linked':
      return true;
    case 'error':
      takePending(storage);
      fail(f.code);
      return true;
    case 'pending': {
      const p = peekPending(storage);
      if (!p) {
        fail('sso_handoff_lost');
        return true;
      }
      auth.ssoPending = { code: f.code, need: f.need, serverUrl: p.serverUrl };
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
  const key = await confirmSsoPending({ serverUrl: p.serverUrl, remember: p.remember, publicKey: p.publicKey, verifier: p.verifier }, pend.code, pend.need, input);
  takePending(storage);
  auth.ssoPending = null;
  return key;
}
