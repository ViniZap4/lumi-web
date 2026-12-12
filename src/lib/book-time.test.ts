import { describe, expect, it } from 'vitest';
import { wallInstant, wallNow } from './book-time.ts';

describe('book wall clocks (SPEC-QUADRO-VIVO §10.1)', () => {
  it('reads and writes the book zone, not the device', () => {
    const ms = Date.UTC(2026, 11, 10, 13, 5);
    expect(wallNow('America/Sao_Paulo', ms)).toBe('2026-12-10 10:05');
    expect(wallNow('Asia/Tokyo', ms)).toBe('2026-12-10 22:05');
    expect(wallInstant('2026-12-10 10:05', 'America/Sao_Paulo')).toBe(ms);
    expect(wallInstant('2026-12-10 22:05', 'Asia/Tokyo')).toBe(ms);
    expect(wallNow('', ms)).toBe('2026-12-10 10:05'); // unknown yet: the default zone
  });
});
