// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { addPending, convDrafts, draftOf, markSeen, pendingIn, pendingOf, saveDraft, seenOf, sweepConvLocal, wipeConvScope, wipeConvVault } from './conv-local.ts';

const A = 'https%3A%2F%2Fa|u1';
const B = 'https%3A%2F%2Fb|u2';
const P = (key: string, body: string) => ({ key, op: 'comment.add' as const, args: { body }, at: 1 });

describe('conversation drafts, read markers and Pendente (per device and account, D4)', () => {
  beforeEach(() => localStorage.clear());
  it('keys by server, account, book and note; an empty draft is none', () => {
    saveDraft(A, 'v1', 'n1', { text: 'oi', re: 'c1' });
    expect(draftOf(A, 'v1', 'n1')).toEqual({ text: 'oi', re: 'c1' });
    expect(draftOf(B, 'v1', 'n1')).toEqual({ text: '', re: null });
    saveDraft(A, 'v1', 'n1', { text: '  ', re: null });
    expect(localStorage.length).toBe(0);
  });
  it('the marker is a book wall clock', () => {
    expect(seenOf(A, 'v1', 'n1')).toBeNull();
    markSeen(A, 'v1', 'n1', '2026-12-11 14:05');
    expect(seenOf(A, 'v1', 'n1')).toBe('2026-12-11 14:05');
  });
  it('an unknown account scope stays in memory, never under a shared key', () => {
    saveDraft(null, 'v1', 'n1', { text: 'oi', re: null });
    markSeen(null, 'v1', 'n1', '2026-12-11 14:05');
    addPending(null, 'v1', 'n1', P('k1', 'x'));
    expect(localStorage.length).toBe(0);
    expect(draftOf(null, 'v1', 'n1').text).toBe('oi');
    expect(pendingIn(null).map((p) => p.key)).toEqual(['k1']);
    wipeConvScope(A);
    expect(draftOf(null, 'v1', 'n1').text).toBe('');
  });
  it('Pendente belongs to its account: another one never sees it', () => {
    addPending(A, 'v1', 'n1', P('k1', 'de A'));
    expect(pendingIn(A).map((p) => p.args.body)).toEqual(['de A']);
    expect(pendingIn(B)).toEqual([]);
    expect(pendingOf(B, 'v1', 'n1')).toEqual([]);
  });
  it('wipes with the replicas and exports first: an account, a book, accounts that left, the first-wave keys', () => {
    saveDraft(A, 'v1', 'n1', { text: 'a', re: null });
    saveDraft(A, 'v2', 'n1', { text: 'b', re: null });
    addPending(A, 'v2', 'n2', P('k1', 'p'));
    markSeen(A, 'v1', 'n1', '2026-12-11 14:05');
    saveDraft(B, 'v1', 'n1', { text: 'c', re: null });
    localStorage.setItem('lumi.comments.pending', JSON.stringify([{ key: 'old', vault: 'v1', note: 'n1', op: 'comment.add', args: { body: 'sem conta' } }]));
    expect(convDrafts(A).map((d) => d.text).sort()).toEqual(['a', 'b', 'p', 'sem conta']);
    wipeConvVault(A, 'v1');
    expect(seenOf(A, 'v1', 'n1')).toBeNull();
    expect(draftOf(A, 'v2', 'n1').text).toBe('b');
    wipeConvScope(A);
    expect(draftOf(A, 'v2', 'n1').text).toBe('');
    expect(pendingIn(A)).toEqual([]);
    expect(localStorage.getItem('lumi.comments.pending')).toBeNull();
    sweepConvLocal(new Set());
    expect(draftOf(B, 'v1', 'n1').text).toBe('');
  });
});
