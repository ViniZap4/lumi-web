// The account switch in the palette (LUMI-363): "Trocar de conta…"
// (`Space u`) and one "Trocar para @user" per other account. Shared by the
// book shell and Início; the work itself is lib/account-switch.ts (lazy).
import { accounts } from './accounts.svelte.ts';
import { accountDisplay } from './account-display.ts';
import { books } from './books.svelte.ts';
import { uiState } from './uistate.svelte.ts';
import { fmt } from './i18n/core.svelte.ts';
import t from './i18n/catalog/books.ts';
import type { PaletteCommand } from './palette.ts';

export function accountCommands(): PaletteCommand[] {
  const now = books.activeAccountKey();
  const group = 'conta account trocar switch';
  return [
    { id: 'account-switch', title: t.account.cmd, keys: '␣u', leader: 'u', group, run: () => (uiState.accountSwitcher = true) },
    ...accounts.list
      .filter((a) => a.key !== now)
      .map((a) => ({
        id: 'account:' + a.key,
        title: fmt(t.account.cmdTo, { account: accountDisplay(accounts.list, a) }),
        group: `${group} ${a.display_name} ${a.server_url}`,
        run: () => void import('./account-switch.ts').then((m) => m.goToAccount(a.key)),
      })),
  ];
}
