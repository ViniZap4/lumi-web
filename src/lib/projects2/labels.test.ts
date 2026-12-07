import { describe, expect, it } from 'vitest';
import { newIssueRegistry } from '../ops/projects2-parse.ts';
import { applyCompletion, completeLabel, knownLabels, labelStyle, labelsDelta, parseTagList, tagsText, toneColor } from './labels.ts';
import type { Row } from './types.ts';

const reg = (() => {
  const r = newIssueRegistry(null, null, [{ id: 'Sync', color: 'blue' }, { id: 'spec', color: '3' }]);
  if (!('reg' in r)) throw new Error(r.error);
  return r.reg;
})();
const row = (labels: string[]): Row => ({ path: 'a', key: 'A-1', title: 't', type: 'task', status: 'todo', category: 'todo', rank: 'K', projects: [], labels });

describe('tags', () => {
  it('tones are theme tokens, never hex; unknown is neutral', () => {
    expect(toneColor('blue')).toBe('var(--color-info)');
    expect(toneColor('3')).toBe('var(--color-accent)');
    expect(toneColor('#ff0000')).toBeUndefined();
    expect(labelStyle(reg, 'sync')).toBe('--tag: var(--color-info)');
    expect(labelStyle(reg, 'nope')).toBe('');
  });
  it('known: registry first, then rows by use', () => {
    expect(knownLabels(reg, [row(['web', 'sync']), row(['web']), row(['api'])])).toEqual(['Sync', 'spec', 'web', 'api']);
  });
  it('completes the token under the caret', () => {
    const known = ['Sync', 'spec', 'web'];
    const t = 'type:bug #s';
    const c = completeLabel(t, t.length, known)!;
    expect(c.items).toEqual(['Sync', 'spec']);
    expect(applyCompletion(t, c, 'Sync')).toEqual({ text: 'type:bug #Sync', caret: 14 });
    expect(completeLabel('abc', 3, known)).toBeNull();
    expect(completeLabel('-#w', 3, known)!.negate).toBe(true);
    expect(completeLabel('#a,w', 4, known)!.items).toEqual(['web']);
  });
  it('the header editor parses tags and sends a delta', () => {
    expect(parseTagList('#sync, Spec  #"duas palavras" #SYNC', reg)).toEqual(['Sync', 'spec', 'duas palavras']);
    expect(labelsDelta(['a', 'b'], ['B', 'c'])).toEqual({ add: ['c'], remove: ['a'] });
    expect(tagsText(['a', 'duas palavras'])).toBe('#a #"duas palavras"');
  });
});
