// SPEC-KEYMAP §4.9 conformance for the `projects2` context: the web gates
// every case (spec/vectors/keymap/keymap.cases.json). Skips without spec/.

import { describe, expect, it } from 'vitest';
import type { KeyLike } from '../shell-keymap.ts';
import { Projects2Keymap } from './keys.ts';
import { pnavPending } from '../../test/pnav-gate.ts';
import type { ViewId } from './types.ts';

interface Case {
  id: string;
  context: string;
  keys: string[];
  state?: { tab?: ViewId; panel?: boolean; selection?: boolean; dock?: 'left' | 'right' | 'bottom' } | null;
  expect: { command: string | null; args?: Record<string, unknown>; pending?: string; notice?: string };
  clients?: string[];
  changes_for?: string[];
  change?: string;
}

const a = import.meta.glob('/spec/vectors/keymap/keymap.cases.json', { eager: true, import: 'default' });
const b = import.meta.glob('../../../../spec/vectors/keymap/keymap.cases.json', { eager: true, import: 'default' });
const doc = (Object.values(a)[0] ?? Object.values(b)[0]) as { cases: Case[] } | undefined;
// Project-navigation cases (SPEC-NAVEGACAO-PROJETOS, `change: PNAV`) that
// list the web in `changes_for` are report-only, except the N1 allowlist
// (src/test/pnav-gate.ts), which always runs as gating.
const cases = (doc?.cases ?? []).filter((c) => c.context === 'projects2' && (!c.clients || c.clients.includes('web')) && !pnavPending(c));

function toKey(k: string): KeyLike {
  const base = { ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };
  const named: Record<string, string> = { '<CR>': 'Enter', '<Esc>': 'Escape', '<Space>': ' ' };
  if (named[k]) return { ...base, key: named[k] };
  if (k === '<Tab>') return { ...base, key: 'Tab' };
  if (k === '<S-Tab>') return { ...base, key: 'Tab', shiftKey: true };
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
      // No state: the default view (Quadro, SPEC-NAVEGACAO-PROJETOS §2).
      for (const k of c.keys) got = km.feed(toKey(k), { tab: c.state?.tab ?? 'board', panel: c.state?.panel === true, selection: c.state?.selection === true, dock: c.state?.dock });
      expect(got?.command ?? null).toBe(c.expect.command);
      if (c.expect.args) expect((got as { args?: unknown }).args).toEqual(c.expect.args);
      if (c.expect.notice) expect((got as { notice?: boolean }).notice).toBe(true);
      if (c.expect.command === 'pending' && c.expect.pending) expect((got as { pending?: string }).pending).toBe(c.expect.pending);
    });
  }
});

describe('projects2 keymap', () => {
  const k = (key: string) => ({ key, ctrlKey: false, metaKey: false, altKey: false });
  it('1-6 pick a view at once; 7-9 start a count that j and k take', () => {
    const km = new Projects2Keymap();
    expect(km.feed(k('5'))).toEqual({ command: 'project.tab', args: { view: 'roadmap' } });
    expect(km.feed(k('7'))).toEqual({ command: 'pending', pending: '7' });
    expect(km.feed(k('2'))).toEqual({ command: 'pending', pending: '72' });
    expect(km.feed(k('j'))).toEqual({ command: 'cursor.down', args: { n: 72 } });
  });
  it('g digits Enter jumps to a cycle; the legend shows g42', () => {
    const km = new Projects2Keymap();
    km.feed(k('g'));
    km.feed(k('4'));
    expect(km.feed(k('2'))).toEqual({ command: 'pending', pending: 'g42' });
    expect(km.pending).toBe('g42');
    expect(km.feed(k('Enter'))).toEqual({ command: 'cycle.goto', args: { n: 42 } });
    expect(km.pending).toBe('');
  });
  it('Esc drops a chord before it climbs the ladder', () => {
    const km = new Projects2Keymap();
    km.feed(k('s'));
    expect(km.feed(k('Escape'), { tab: 'board', panel: true })).toEqual({ command: 'noop' });
    expect(km.feed(k('Escape'), { tab: 'board', panel: true })).toEqual({ command: 'panel.close' });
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

describe.skipIf(!doc)('the N1 allowlist runs as gating', () => {
  it('runs every allowlisted projects2 case', () => {
    const ids = new Set(cases.map((c) => c.id));
    for (const id of ['km.projects2.1', 'km.projects2.g42_3cCR3e_', 'km.projects2._5d_c.cycle', 'km.projects2.ga']) expect(ids.has(id)).toBe(true);
  });
});
