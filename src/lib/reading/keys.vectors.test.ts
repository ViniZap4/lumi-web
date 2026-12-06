// SPEC-KEYMAP §4.8 conformance for the `reading` context: the web gates
// every case (spec/vectors/keymap/keymap.cases.json), and the entry cases
// (`Space v r` = reading.enter in reader, preview, editor.normal) through the
// leader tree the palette runs. Skips without spec/.

import { describe, expect, it } from 'vitest';
import type { KeyLike } from '../shell-keymap.ts';
import { ReadingKeymap, type ReadingKey } from './keys.ts';
import { READING_LEADER } from './entry.svelte.ts';

interface Case {
  id: string;
  context: string;
  keys: string[];
  expect: { command: string | null; args?: Record<string, unknown> };
  clients?: string[];
  changes_for?: string[];
}

const a = import.meta.glob('/spec/vectors/keymap/keymap.cases.json', { eager: true, import: 'default' });
const b = import.meta.glob('../../../../spec/vectors/keymap/keymap.cases.json', { eager: true, import: 'default' });
const doc = (Object.values(a)[0] ?? Object.values(b)[0]) as { cases: Case[] } | undefined;
const web = (c: Case) => !c.clients || c.clients.includes('web');
const cases = (doc?.cases ?? []).filter((c) => c.context === 'reading' && web(c));
const entries = (doc?.cases ?? []).filter((c) => c.expect.command === 'reading.enter' && web(c));

function toKey(k: string): KeyLike {
  const base = { ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };
  const named: Record<string, string> = { '<CR>': 'Enter', '<Esc>': 'Escape', '<Tab>': 'Tab', '<Space>': ' ', '<Down>': 'ArrowDown', '<Up>': 'ArrowUp', '<Left>': 'ArrowLeft', '<Right>': 'ArrowRight' };
  return { ...base, key: named[k] ?? k };
}

describe.skipIf(!doc)('keymap vectors: reading context (web, enforced)', () => {
  it('has cases to run', () => {
    expect(cases.length).toBeGreaterThan(30);
    expect(entries.length).toBe(3);
  });
  it('is enforced here: no case lists web in changes_for', () => {
    for (const c of [...cases, ...entries]) expect(c.changes_for ?? []).not.toContain('web');
  });
  for (const c of cases) {
    it(`${c.id}: ${c.keys.join(' ')}`, () => {
      const km = new ReadingKeymap();
      let got: ReadingKey | null = null;
      for (const k of c.keys) got = km.feed(toKey(k));
      expect(got?.command ?? null).toBe(c.expect.command);
      if (c.expect.args) expect((got as { args?: unknown }).args).toEqual(c.expect.args);
    });
  }
  for (const c of entries) {
    it(`${c.id}: Space ${READING_LEADER} opens reading`, () => {
      expect(c.keys).toEqual(['<Space>', ...READING_LEADER.split('')]);
      expect(c.expect.args).toEqual({ mode: 'last' });
    });
  }
});

describe('reading keymap', () => {
  it('a chord expires', () => {
    let t = 0;
    const km = new ReadingKeymap(() => t);
    expect(km.feed({ key: ']', ctrlKey: false, metaKey: false, altKey: false })?.command).toBe('pending');
    expect(km.pending).toBe(']');
    t = 900;
    expect(km.feed({ key: ']', ctrlKey: false, metaKey: false, altKey: false })?.command).toBe('pending');
  });
  it('modified keys fall through', () => {
    const km = new ReadingKeymap();
    expect(km.feed({ key: 'd', ctrlKey: true, metaKey: false, altKey: false })).toBeNull();
    expect(km.feed({ key: 'k', ctrlKey: false, metaKey: true, altKey: false })).toBeNull();
  });
});
