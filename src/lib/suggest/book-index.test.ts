import { describe, it, expect } from 'vitest';
import { BookIndex, crawl, staleNotes, indexOne } from './book-index.ts';
import { scanNote } from './scan.ts';
import type { NoteSummary } from '../types.ts';

const note = (id: string, updated: string, kind?: 'canvas'): NoteSummary => ({ id, vault_id: 'v', path: id + '.md', title: id, created_at: '', updated_at: updated, kind });

describe('BookIndex', () => {
  it('aggregates tag counts per note (case-insensitive) and keys', () => {
    const ix = new BookIndex();
    ix.set('a', '1', scanNote('#Work #work #home'));
    ix.set('b', '1', scanNote('---\ntags: [work]\nstatus: x\n---\nbody'));
    expect(ix.tags()).toEqual([{ name: 'Work', count: 2 }, { name: 'home', count: 1 }]);
    expect(ix.fmKeys().map((k) => k.name)).toEqual(['status', 'tags']);
  });
  it('live facts win over fetched ones; retain drops gone notes', () => {
    const ix = new BookIndex();
    ix.set('a', '1', scanNote('#old'));
    ix.setLive('a', scanNote('#new'));
    expect(ix.tags().map((t) => t.name)).toEqual(['new']);
    ix.set('b', '1', scanNote('#b'));
    ix.retain(new Set(['a']));
    expect(ix.size).toBe(1);
  });
});

describe('crawl', () => {
  it('fetches only stale markdown notes, most recent first, skipping self', async () => {
    const ix = new BookIndex();
    ix.set('fresh', '5', scanNote(''));
    const list = [note('old', '1'), note('fresh', '5'), note('new', '9'), note('self', '9'), note('c', '9', 'canvas')];
    const todo = staleNotes(ix, list, 'self');
    expect(todo.map((n) => n.id)).toEqual(['new', 'old']);
    const fetched: string[] = [];
    const n = await crawl(ix, todo, {
      fetch: async (id) => {
        fetched.push(id);
        return { body: `#t-${id}`, frontmatter: { title: id } };
      },
      idle: async () => {},
      alive: () => true,
    });
    expect(n).toBe(2);
    expect(fetched).toEqual(['new', 'old']);
    expect(ix.has('new', '9')).toBe(true);
    expect(ix.fmKeys()).toEqual([{ name: 'title', count: 2 }]);
    expect(staleNotes(ix, list, 'self')).toEqual([]);
  });
  it('stops at the first error (offline) and when no longer alive', async () => {
    const ix = new BookIndex();
    let calls = 0;
    expect(await crawl(ix, [note('a', '1'), note('b', '1')], { fetch: async () => { calls++; throw new Error('offline'); }, idle: async () => {}, alive: () => true })).toBe(0);
    expect(calls).toBe(1);
    expect(await crawl(ix, [note('a', '1')], { fetch: async () => ({ body: '' }), idle: async () => {}, alive: () => false })).toBe(0);
  });
  it('indexOne fetches a missing note once', async () => {
    const ix = new BookIndex();
    let calls = 0;
    const fetch = async () => { calls++; return { body: '# H1' }; };
    expect((await indexOne(ix, note('a', '1'), fetch))!.headings).toEqual(['H1']);
    await indexOne(ix, note('a', '1'), fetch);
    expect(calls).toBe(1);
  });
});
