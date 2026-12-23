// LUMI-406 review: what a peer says about itself is untrusted.
import { describe, expect, it } from 'vitest';
import { peerName, publicName, safeColor } from './presence-user.ts';

describe('safeColor', () => {
  it('takes only #rrggbb and #rrggbbaa', () => {
    expect([safeColor('#9ece6a', 'd'), safeColor('#9ECE6A33', 'd')]).toEqual(['#9ece6a', '#9ECE6A33']);
    for (const bad of ['#9ece6a; position: fixed; inset: 0', '#9ece6a\n', 'red', '#fff', '#9ece6a3', 'url(https://x)', 'var(--x)', '', 5, null, undefined, {}, ['#9ece6a']]) expect(safeColor(bad, 'd')).toBe('d');
  });
});

describe('peerName', () => {
  it('only text is a name', () => {
    for (const bad of [5, {}, [], null, undefined, true, '', '  ', '\u202e\u200b']) expect(peerName(bad, 'x')).toBe('x');
    expect(peerName(' Ana Júlia 👩‍💻 ', 'x')).toBe('Ana Júlia 👩‍💻');
  });
  it('at most 80, never half a character', () => {
    expect(peerName('a'.repeat(1 << 20), 'x')).toBe('a'.repeat(80));
    expect(peerName('a'.repeat(79) + '😀b', 'x')).toBe('a'.repeat(79));
    expect(peerName('a'.repeat(78) + '😀b', 'x')).toBe('a'.repeat(78) + '😀');
    expect(peerName('\ud83dAna\ude00', 'x')).toBe('Ana');
  });
  it('one line, in the order it is read', () => {
    expect(peerName('Ana\n\tBia\0', 'x')).toBe('Ana Bia');
    expect(peerName('\u202eanA\u2066\u200f', 'x')).toBe('anA');
  });
});

describe('publicName', () => {
  it('the display name; else the username, never a whole e-mail address', () => {
    expect(publicName({ username: 'ana', display_name: 'Ana' })).toBe('Ana');
    expect(publicName({ username: 'ana', display_name: '' })).toBe('ana');
    expect(publicName({ username: 'ana@example.com', display_name: ' ' })).toBe('ana');
    expect(publicName({ username: 'ana@example.com', display_name: 'ana@example.com' })).toBe('ana');
  });
});
