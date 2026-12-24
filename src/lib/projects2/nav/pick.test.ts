import { describe, expect, it } from 'vitest';
import { pickRange, takesPlace } from './pick.ts';

describe('pickRange', () => {
  it('takes the rows from the anchor to the cursor, without group headers', () => {
    const r = pickRange(['h:a', 'A', 'B', 'h:b', 'C', 'D'], 'B', 'C', new Set());
    expect([...r!.picked]).toEqual(['B', 'C']);
  });
  it('an anchor that left hands over to the far end of what is still picked', () => {
    const r = pickRange(['A', 'B', 'C', 'D'], 'gone', 'D', new Set(['B', 'C']));
    expect(r!.anchor).toBe('B');
    expect([...r!.picked]).toEqual(['B', 'C', 'D']);
  });
  it('a cursor on no row changes nothing', () => {
    expect(pickRange(['A'], 'A', 'gone', new Set(['A']))).toBeNull();
  });
});

describe('takesPlace', () => {
  it('the row after, over headers and rows that left too', () => {
    expect(takesPlace(['A', 'B', 'h:x', 'C', 'D'], 'A', ['h:x', 'D'])).toEqual({ id: 'D', from: 'next' });
  });
  it('the one before when it was the last; none in an empty list', () => {
    expect(takesPlace(['A', 'B'], 'B', ['A'])).toEqual({ id: 'A', from: 'prev' });
    expect(takesPlace(['A'], 'A', [])).toBeNull();
  });
});
