import { describe, it, expect } from 'vitest';
import { minimalChange } from './accept.ts';

describe('minimalChange (one minimal ranged edit)', () => {
  it('trims the shared prefix', () => {
    expect(minimalChange('pro', 10, 'project')).toEqual({ from: 13, to: 13, insert: 'ject' });
  });
  it('trims the shared suffix (a reused `]`)', () => {
    expect(minimalChange('ti]', 5, 'tip]')).toEqual({ from: 7, to: 7, insert: 'p' });
  });
  it('replaces only what differs', () => {
    expect(minimalChange('Tsk', 0, 'Task')).toEqual({ from: 1, to: 1, insert: 'a' });
    expect(minimalChange('abc', 0, 'xyz')).toEqual({ from: 0, to: 3, insert: 'xyz' });
  });
  it('no change → null', () => {
    expect(minimalChange('tag', 0, 'tag')).toBeNull();
  });
  it('never splits a surrogate pair', () => {
    const c = minimalChange('😀a', 0, '😃a')!;
    expect(c.from).toBe(0);
    expect(c.insert).toBe('😃');
  });
});
