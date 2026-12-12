// SPEC-KEYMAP §4.9 conformance for the `projects2` context: the web gates
// every case (spec/vectors/keymap/keymap.cases.json). Skips without spec/.

import { describe, expect, it } from 'vitest';
import type { KeyLike } from '../shell-keymap.ts';
import { Projects2Keymap } from './keys.ts';
import type { ViewId } from './types.ts';

interface Case {
  id: string;
  context: string;
  keys: string[];
  state?: { tab?: ViewId; panel?: boolean };
  expect: { command: string | null; args?: Record<string, unknown>; pending?: string };
  clients?: string[];
  changes_for?: string[];
  change?: string;
}

const a = import.meta.glob('/spec/vectors/keymap/keymap.cases.json', { eager: true, import: 'default' });
const b = import.meta.glob('../../../../spec/vectors/keymap/keymap.cases.json', { eager: true, import: 'default' });
const doc = (Object.values(a)[0] ?? Object.values(b)[0]) as { cases: Case[] } | undefined;
// Project-navigation cases (SPEC-NAVEGACAO-PROJETOS, `change: PNAV`) that
// still list the web in `changes_for` are report-only until the web's N1–N5.
const pnavPending = (c: Case): boolean => c.change === 'PNAV' && (c.changes_for ?? []).includes('web');
const cases = (doc?.cases ?? []).filter((c) => c.context === 'projects2' && (!c.clients || c.clients.includes('web')) && !pnavPending(c));

function toKey(k: string): KeyLike {
  const base = { ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };
  const named: Record<string, string> = { '<CR>': 'Enter', '<Esc>': 'Escape', '<Space>': ' ' };
  if (named[k]) return { ...base, key: named[k] };
  if (k === '<Tab>') return { ...base, key: 'Tab' };
  if (k === '<A-Left>' || k === '<A-Right>') return { ...base, key: k === '<A-Left>' ? 'ArrowLeft' : 'ArrowRight', altKey: true };
  let m = /^<C-(.)>$/.exec(k);
  if (m) return { ...base, key: m[1], ctrlKey: true };
  m = /^<D-(.)>$/.exec(k);
  if (m) return { ...base, key: m[1], metaKey: true };
  return { ...base, key: k };
}

describe.skipIf(!doc)('keymap vectors: projects2 (web, enforced)', () => {
  it('has cases to run', () => expect(cases.length).toBeGreaterThan(100));
  it('is enforced here: only PNAV cases list web in changes_for', () => {
    for (const c of doc?.cases ?? []) if (c.context === 'projects2' && (c.changes_for ?? []).includes('web')) expect(c.change, c.id).toBe('PNAV');
  });
  for (const c of cases) {
    it(`${c.id}: ${c.keys.join(' ')} ${c.state?.tab ?? ''}`, () => {
      const km = new Projects2Keymap();
      let got: ReturnType<Projects2Keymap['feed']> = null;
      for (const k of c.keys) got = km.feed(toKey(k), { tab: c.state?.tab ?? 'list', panel: c.state?.panel === true });
      expect(got?.command ?? null).toBe(c.expect.command);
      if (c.expect.args) expect((got as { args?: unknown }).args).toEqual(c.expect.args);
      if (c.expect.command === 'pending' && c.expect.pending) expect((got as { pending?: string }).pending).toBe(c.expect.pending);
    });
  }
});

describe('projects2 keymap', () => {
  const k = (key: string) => ({ key, ctrlKey: false, metaKey: false, altKey: false });
  it('counts 5-9 start a count that j and k take', () => {
    const km = new Projects2Keymap();
    km.feed(k('1'));
    expect(km.feed(k('7'))).toEqual({ command: 'pending', pending: '7' });
    expect(km.feed(k('j'))).toEqual({ command: 'cursor.down', args: { n: 7 } });
  });
  it('a chord expires', () => {
    let t = 0;
    const km = new Projects2Keymap(() => t);
    expect(km.feed(k('s'))?.command).toBe('pending');
    t = 900;
    expect(km.feed(k('b'))).toBeNull();
  });
  it('a broken chord retries the key alone', () => {
    const km = new Projects2Keymap();
    km.feed(k('s'));
    expect(km.feed(k('j'))?.command).toBe('cursor.down');
  });
});
