// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { tabText } from './tab-text.ts';
import { ORPHAN_DIRTY_RETENTION_MS } from './offline-store.ts';
import { addPending, convDrafts, draftOf, markSeen, pendingIn, pendingOf, saveDraft, seenOf, wipeConv } from './conv-local.ts';
import { sweepConvLocal } from './conv-sweep.ts';
import { claim } from './unowned.ts';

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
    wipeConv(A);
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
    wipeConv(A, 'v1');
    expect(seenOf(A, 'v1', 'n1')).toBeNull();
    expect(draftOf(A, 'v2', 'n1').text).toBe('b');
    wipeConv(A);
    expect(draftOf(A, 'v2', 'n1').text).toBe('');
    expect(pendingIn(A)).toEqual([]);
    expect(localStorage.getItem('lumi.comments.pending')).toBeNull();
  });

  const T0 = 1e12;
  const DAYS = ORPHAN_DIRTY_RETENTION_MS;
  const write = () => {
    saveDraft(A, 'v1', 'n1', { text: 'rascunho', re: null });
    addPending(A, 'v1', 'n1', P('k1', 'pendente'));
    markSeen(A, 'v1', 'n1', '2026-12-11 14:05');
  };
  const kept = () => [draftOf(A, 'v1', 'n1').text, ...pendingOf(A, 'v1', 'n1').map((p) => p.args.body)].filter(Boolean);
  it('H2: a tab that does not know the account keeps its text, 14 days from the first time it met it', () => {
    write();
    sweepConvLocal(new Set([B]), T0);
    expect(kept()).toEqual(['rascunho', 'pendente']);
    expect(seenOf(A, 'v1', 'n1')).not.toBeNull();
    sweepConvLocal(new Set([B]), T0 + DAYS - 1);
    expect(kept()).toHaveLength(2);
    sweepConvLocal(new Set([B]), T0 + DAYS);
    expect(kept()).toEqual([]);
    expect(localStorage.length).toBe(0); // the mark too
  });
  it('H2: the account back, by a start, a write or a sign-in, ends the count', () => {
    for (const back of [() => sweepConvLocal(new Set([A]), T0 + 5), () => saveDraft(A, 'v1', 'n1', { text: 'rascunho', re: null }), () => claim(A)]) {
      localStorage.clear();
      write();
      sweepConvLocal(new Set(), T0);
      back();
      sweepConvLocal(new Set(), T0 + DAYS);
      expect(kept()).toHaveLength(2);
      sweepConvLocal(new Set(), T0 + DAYS - 1000); // the clock was set back
      sweepConvLocal(new Set(), T0 + 2 * DAYS - 1000);
      expect(kept()).toEqual([]);
    }
  });
  it('a storage that refuses keeps the comment in the tab, for its account only', () => {
    const set = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    addPending(A, 'v1', 'n1', P('k1', 'x'));
    set.mockRestore();
    expect(pendingIn(A).map((p) => p.key)).toEqual(['k1']);
    expect(pendingIn(B)).toEqual([]);
    wipeConv(B);
    expect(pendingIn(A)).toHaveLength(1);
    wipeConv(A);
    expect(pendingIn(A)).toEqual([]);
    expect(tabText.size).toBe(0);
  });
  it('what another tab stored while this one could not is not lost when the storage works again', () => {
    addPending(A, 'v1', 'n1', P('k0', 'antes'));
    const set = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    expect(addPending(A, 'v1', 'n1', P('k1', 'desta aba'))).toBe(false);
    set.mockRestore();
    const k = [...tabText.keys()][0];
    localStorage.setItem(k, JSON.stringify([...JSON.parse(localStorage.getItem(k)!), P('k2', 'de outra aba')])); // the other tab
    expect(pendingOf(A, 'v1', 'n1').map((p) => p.key)).toEqual(['k0', 'k2', 'k1']);
    expect(addPending(A, 'v1', 'n1', P('k3', 'mais'))).toBe(true);
    expect(tabText.size).toBe(0);
    expect(JSON.parse(localStorage.getItem(k)!).map((p: { key: string }) => p.key)).toEqual(['k0', 'k2', 'k1', 'k3']);
  });
});
