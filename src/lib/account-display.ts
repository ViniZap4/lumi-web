// How an account reads in sign-out copy (SPEC-LIVROS §8.1, owner decision
// 2026-12-11): "@user", plus the server host when another account on this
// device shares the username ("@vini (lumi.work.com)").
import { serverLabel } from './serverurl.ts';

interface AccountLike {
  username: string;
  server_url: string;
}

export function accountDisplay(list: readonly AccountLike[], a: AccountLike): string {
  const name = '@' + a.username;
  const lower = a.username.toLowerCase();
  const clash = list.some((o) => o.server_url !== a.server_url && o.username.toLowerCase() === lower);
  return clash ? `${name} (${serverLabel(a.server_url)})` : name;
}
