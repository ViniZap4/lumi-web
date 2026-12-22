import { describe, it, expect, beforeEach } from 'vitest';
import { RECENTS_CAP, RECENTS_KEY, clearRecents, cycleFilter, forgetRecents, recentsOfBook, mergeRecents, pushRecent, readRecents, recordRecent, sanitizeRecents, sweepRecents, type RecentEntry } from './recents.ts';

const A = 'https://a.example#ana';
const B = 'https://b.example#bia';
const e = (vault: string, note: string, at: string, title = note): RecentEntry => ({ vault, note, title, kind: 'markdown', at });

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('recents (Início, per device, per account)', () => {
  it('pushRecent moves a reopened note to the front, de-duplicated and capped', () => {
    let l: RecentEntry[] = [];
    for (let i = 0; i < RECENTS_CAP + 5; i++) l = pushRecent(l, e('v', 'n' + i, `2026-12-01T00:00:${String(i).padStart(2, '0')}Z`));
    expect(l).toHaveLength(RECENTS_CAP);
    l = pushRecent(l, e('v', 'n10', '2026-12-02T00:00:00Z'));
    expect(l[0].note).toBe('n10');
    expect(l.filter((x) => x.note === 'n10')).toHaveLength(1);
  });

  it('records per account key and reads back', () => {
    recordRecent(A, { vault: 'va', note: 'x', title: 'Plano', kind: 'kanban', at: '2026-12-01T10:00:00Z' }, localStorage);
    recordRecent(B, { vault: 'vb', note: 'y', title: 'Diário', kind: 'markdown', at: '2026-12-01T11:00:00Z' }, localStorage);
    expect(readRecents(A, localStorage).map((r) => r.title)).toEqual(['Plano']);
    expect(readRecents(A, localStorage)[0].kind).toBe('kanban');
    expect(localStorage.getItem(RECENTS_KEY + B)).toContain('Diário');
  });

  it('a corrupt or hostile blob degrades field by field', () => {
    expect(sanitizeRecents('nope')).toEqual([]);
    const out = sanitizeRecents([{ vault: 'v', note: 'n', at: 'x' }, { vault: 'v', note: 'n', title: 'a\u0000b', kind: 'evil', at: '2026-01-01T00:00:00Z' }, null, { vault: 'v', note: 'n', at: '2026-01-02T00:00:00Z' }]);
    expect(out).toEqual([{ vault: 'v', note: 'n', title: 'a b', kind: 'markdown', at: '2026-01-01T00:00:00Z' }]);
    localStorage.setItem(RECENTS_KEY + A, '{not json');
    expect(readRecents(A, localStorage)).toEqual([]);
  });

  it('merge: newest first across accounts, capped, without books gone from the device', () => {
    const rows = mergeRecents(
      [
        { account: A, entries: [e('va', '1', '2026-12-01T03:00:00Z'), e('gone', '2', '2026-12-01T09:00:00Z')] },
        { account: B, entries: [e('vb', '3', '2026-12-01T05:00:00Z')] },
      ],
      12,
      (v) => v !== 'gone',
    );
    expect(rows.map((r) => [r.account, r.note])).toEqual([[B, '3'], [A, '1']]);
    expect(mergeRecents([{ account: A, entries: [e('va', '1', '2026-12-01T03:00:00Z'), e('va', '2', '2026-12-01T04:00:00Z')] }], 1)).toHaveLength(1);
  });

  it('a folder resync drops the book\'s recents absent from the new list, in both storages (SPEC-ENTERPRISE §8.8)', () => {
    recordRecent(A, { vault: 'va', note: 'x', title: 'Salários', kind: 'markdown' }, localStorage);
    recordRecent(A, { vault: 'va', note: 'y', title: 'Plano', kind: 'markdown' }, localStorage);
    recordRecent(A, { vault: 'vz', note: 'x', title: 'Outro livro', kind: 'markdown' }, localStorage);
    recordRecent(A, { vault: 'va', note: 'x', title: 'Salários', kind: 'markdown' }, sessionStorage);
    recordRecent(B, { vault: 'va', note: 'x', title: 'Outra conta', kind: 'markdown' }, localStorage);
    expect(forgetRecents(A, 'va', ['y'])).toBe(2);
    expect(readRecents(A, localStorage).map((r) => r.title).sort()).toEqual(['Outro livro', 'Plano']);
    expect(readRecents(A, sessionStorage)).toEqual([]);
    expect(readRecents(B, localStorage)).toHaveLength(1);
    expect(forgetRecents(A, 'va', ['y'])).toBe(0);
  });

  it('sign-out clears the account from both storages (LGPD); the other account stays', () => {
    recordRecent(A, { vault: 'va', note: 'x', title: 't', kind: 'markdown' }, localStorage);
    recordRecent(A, { vault: 'va', note: 'y', title: 't', kind: 'markdown' }, sessionStorage);
    recordRecent(B, { vault: 'vb', note: 'z', title: 't', kind: 'markdown' }, localStorage);
    clearRecents(A);
    expect(readRecents(A, localStorage)).toEqual([]);
    expect(readRecents(A, sessionStorage)).toEqual([]);
    expect(readRecents(B, localStorage)).toHaveLength(1);
  });

  it('sweep drops lists of accounts no longer on this device', () => {
    recordRecent(A, { vault: 'va', note: 'x', title: 't', kind: 'markdown' }, localStorage);
    recordRecent(B, { vault: 'vb', note: 'z', title: 't', kind: 'markdown' }, localStorage);
    localStorage.setItem('lumi.v2.theme', '1');
    sweepRecents(new Set([B]));
    expect(readRecents(A, localStorage)).toEqual([]);
    expect(readRecents(B, localStorage)).toHaveLength(1);
    expect(localStorage.getItem('lumi.v2.theme')).toBe('1');
  });
});

describe('Recentes per book (HOME2)', () => {
  it('filters merged rows to one book of one account', () => {
    const rows = mergeRecents([
      { account: A, entries: [e('v1', 'a', '2026-12-01T10:00:00Z'), e('v2', 'b', '2026-12-01T11:00:00Z')] },
      { account: B, entries: [e('v1', 'c', '2026-12-01T12:00:00Z')] },
    ]);
    expect(recentsOfBook(rows, 'v1', A).map((r) => r.note)).toEqual(['a']);
    expect(recentsOfBook(rows, 'v1', B).map((r) => r.note)).toEqual(['c']);
    expect(recentsOfBook(rows, 'v9', A)).toEqual([]);
  });

  it('b cycles Todos os livros → each book → Todos', () => {
    expect(cycleFilter(['a', 'b'], null)).toBe('a');
    expect(cycleFilter(['a', 'b'], 'a')).toBe('b');
    expect(cycleFilter(['a', 'b'], 'b')).toBeNull();
    expect(cycleFilter(['a', 'b'], null, -1)).toBe('b');
    expect(cycleFilter(['a', 'b'], 'gone')).toBe('a');
    expect(cycleFilter([], 'a')).toBeNull();
  });
});
