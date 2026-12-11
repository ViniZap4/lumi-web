import { describe, expect, it } from 'vitest';
import { accountDisplay } from './account-display.ts';

describe('accountDisplay', () => {
  const list = [
    { username: 'vini', server_url: 'https://lumi.work.com' },
    { username: 'Vini', server_url: 'https://notes.home.net' },
    { username: 'ana', server_url: 'https://lumi.work.com' },
  ];

  it('is @user when the username is unique', () => {
    expect(accountDisplay(list, list[2]!)).toBe('@ana');
  });

  it('adds the host when another server has the same username', () => {
    expect(accountDisplay(list, list[0]!)).toBe('@vini (lumi.work.com)');
    expect(accountDisplay(list, list[1]!)).toBe('@Vini (notes.home.net)');
  });
});
