// Without VITE_LUMI_SERVER_LOCKED nothing changes (LUMI-365).

import { expect, it } from 'vitest';
import { FIXED_SERVER, SERVER_LOCKED, accountAt, otherServerLink, serverAllowed } from './fixed-server.ts';
import auth from './i18n/catalog/auth.ts';

it('is off by default: every server is allowed, no link is refused, names keep the server', () => {
  expect(SERVER_LOCKED).toBe(false);
  expect(FIXED_SERVER).toBeNull();
  expect(serverAllowed('https://anything.example')).toBe(true);
  expect(serverAllowed('')).toBe(true);
  expect(otherServerLink('https://app.example/?server=https://other.example&invite=t')).toBeNull();
  expect(accountAt('ana', 'a.example')).toBe('ana @ a.example');
  expect(auth.login.addServer).toBe('Adicionar servidor');
});
