import { afterEach, describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { IssueIndexStore } from './index-store.ts';
import { scopeKey } from '../offline-store.ts';
import type { Row } from './types.ts';

const row = (id: string, key: string): Row => ({ id, path: `Issues/${key}.md`, key, title: key, type: 'task', status: 'todo', category: 'todo', rank: 'K', projects: [] });

describe('issue index store (LGPD)', () => {
  let s: IssueIndexStore;
  afterEach(async () => s.close());

  it('round-trips rows and head, applies removals, keeps books apart', async () => {
    s = new IssueIndexStore(new IDBFactory());
    await s.apply('a|u1', 'v1', { rows: [row('1', 'A-1'), row('2', 'A-2')], head: 5 });
    await s.apply('a|u1', 'v2', { rows: [row('9', 'B-1')], head: 2 });
    expect((await s.load('a|u1', 'v1'))?.rows.map((r) => r.key).sort()).toEqual(['A-1', 'A-2']);
    await s.apply('a|u1', 'v1', { rows: [row('3', 'A-3')], removed: ['1'], head: 8 });
    const got = await s.load('a|u1', 'v1');
    expect(got?.head).toBe(8);
    expect(got?.rows.map((r) => r.key).sort()).toEqual(['A-2', 'A-3']);
    expect((await s.load('a|u1', 'v2'))?.rows).toHaveLength(1);
    expect(await s.load('a|u1', 'none')).toBeNull();
  });

  it('wipes a book, an account and orphans', async () => {
    s = new IssueIndexStore(new IDBFactory());
    await s.apply('a|u1', 'v1', { rows: [row('1', 'A-1')], head: 1 });
    await s.apply('a|u1', 'v2', { rows: [row('2', 'A-2')], head: 1 });
    await s.apply('a|u2', 'v3', { rows: [row('3', 'A-3')], head: 1 });
    await s.apply(scopeKey('local', 'local'), 'lv', { rows: [row('4', 'L-1')], head: 1 });
    await s.wipeVault('a|u1', 'v1');
    expect(await s.load('a|u1', 'v1')).toBeNull();
    expect(await s.load('a|u1', 'v2')).not.toBeNull();
    await s.wipeScope('a|u1');
    expect(await s.load('a|u1', 'v2')).toBeNull();
    await s.sweepOrphans(new Set());
    expect(await s.load('a|u2', 'v3')).toBeNull();
    expect(await s.load(scopeKey('local', 'local'), 'lv')).not.toBeNull();
  });
});
