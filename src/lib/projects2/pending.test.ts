import { beforeEach, describe, expect, it } from 'vitest';
import { loadPending, newPending, savePending } from './pending.ts';

describe('pending captures', () => {
  beforeEach(() => localStorage.clear());
  it('round-trips and drops the key when empty', () => {
    const p = newPending('!bug x', { title: 'x' });
    savePending('v1', [p]);
    expect(loadPending('v1')).toEqual([p]);
    savePending('v1', []);
    expect(localStorage.getItem('lumi.p2.pending:v1')).toBeNull();
  });
  it('ignores garbage', () => {
    localStorage.setItem('lumi.p2.pending:v1', '{"a":1}');
    expect(loadPending('v1')).toEqual([]);
    localStorage.setItem('lumi.p2.pending:v1', '[{"x":1}]');
    expect(loadPending('v1')).toEqual([]);
  });
  it('keys are unique', () => {
    expect(newPending('a', {}).key).not.toBe(newPending('a', {}).key);
  });
});
