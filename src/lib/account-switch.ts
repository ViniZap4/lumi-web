// Going to another account (LUMI-363). Lazy: loaded by the switcher, the
// palette commands and a sign-in that finishes a switch.
import { accounts } from './accounts.svelte.ts';
import { accountDisplay } from './account-display.ts';
import { books } from './books.svelte.ts';
import { bookVisit } from './settings/visit.svelte.ts';
import { offline } from './offline.svelte.ts';
import { toasts } from './toasts.svelte.ts';
import { uiState } from './uistate.svelte.ts';
import { fmt } from './i18n/core.svelte.ts';
import t from './i18n/catalog/accountSwitch.ts';

/** Switch to `key`; an expired session signs in first, then switches. */
export function goToAccount(key: string): void {
  const a = accounts.get(key);
  if (!a) return;
  if (a.status === 'needs_login') {
    uiState.openSignIn(a.server_url, a.username, key);
    return;
  }
  const from = accounts.get(books.activeAccountKey() ?? '');
  if (!books.switchAccount(key)) return;
  bookVisit.stay(); // from another book's settings: there is no way back now
  const say = { account: accountDisplay(accounts.list, a), from: from ? accountDisplay(accounts.list, from) : '' };
  const queued = !!from && from.key !== key && offline.hasUnsent(from);
  toasts.push(fmt(queued ? t.nowQueued : t.now, say));
}

/** After the sign-in the switch asked for: only if that account is back. */
export function finishSwitch(key: string): void {
  if (accounts.get(key)?.status === 'ok') goToAccount(key);
}
