// SPEC-KEYMAP §4.10 conformance (spec/vectors/keymap): the web gates the
// navigation rows. Skips without spec/.
import { describe, expect, it } from 'vitest';
import { NavKeymap, type KeyLike, type NavContext } from './nav-keys.ts';
import { isNavVectorRow, isQuietNoteRow } from './vector-rows.ts';
import { pnavPending } from '../../test/pnav-gate.ts';

interface Case {
  id: string;
  context: string;
  keys: string[];
  state?: { jumps?: boolean; panel?: boolean; tab?: string; row?: 'field' | 'task' | 'body' | 'comment' | 'link'; composer?: boolean; in_panel?: boolean; selection?: boolean; dock?: 'left' | 'right' | 'bottom'; zoom?: boolean };
  expect: { command: string | null; args?: Record<string, unknown>; notice?: string };
  clients?: string[];
  change?: string;
  changes_for?: string[];
}

const a = import.meta.glob('/spec/vectors/keymap/keymap.cases.json', { eager: true, import: 'default' });
const b = import.meta.glob('../../../../spec/vectors/keymap/keymap.cases.json', { eager: true, import: 'default' });
const doc = (Object.values(a)[0] ?? Object.values(b)[0]) as { cases: Case[] } | undefined;

// Rows whose `changes_for` still lists the web (the typed-property keys of
// SPEC-PROPRIEDADES §9, `change: PROPS`, and project navigation,
// SPEC-NAVEGACAO-PROJETOS, `change: PNAV`) are not this resolver's yet.
// The quiet note (`change: NOTA`, SPEC-KEYMAP §4.12) is gated here.
const pendingHere = (c: Case): boolean => ((c.changes_for ?? []).includes('web') && c.context === 'panel' && c.change === 'PROPS') || pnavPending(c);
const cases = (doc?.cases ?? []).filter((c) => isNavVectorRow(c) && !pendingHere(c) && (!c.clients || c.clients.includes('web')));

function toKey(k: string): KeyLike {
  const base = { ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };
  const named: Record<string, string> = { '<CR>': 'Enter', '<Esc>': 'Escape', '<Space>': ' ', '<Tab>': 'Tab', '<BS>': 'Backspace', '<A-Left>': 'ArrowLeft', '<A-Right>': 'ArrowRight' };
  if (k === '<A-Left>' || k === '<A-Right>') return { ...base, key: named[k], altKey: true };
  if (k === '<D-CR>') return { ...base, key: 'Enter', metaKey: true };
  if (k === '<C-CR>') return { ...base, key: 'Enter', ctrlKey: true };
  if (k === '<S-Tab>') return { ...base, key: 'Tab', shiftKey: true };
  if (named[k]) return { ...base, key: named[k] };
  let m = /^<C-S-(.)>$/.exec(k);
  if (m) return { ...base, key: m[1].toUpperCase(), ctrlKey: true, shiftKey: true };
  m = /^<C-(.)>$/.exec(k);
  if (m) return { ...base, key: m[1], ctrlKey: true };
  m = /^<D-(.)>$/.exec(k);
  if (m) return { ...base, key: m[1], metaKey: true };
  return { ...base, key: k };
}

describe.skipIf(!doc)('keymap vectors: navigation (web)', () => {
  it('has cases to run', () => expect(cases.length).toBeGreaterThan(100));
  // The quiet note's cases (NOTA until 2026-12-12, gated since; §8.1): all run here.
  it('runs the quiet-note cases the web takes', () => expect(cases.filter((c) => isQuietNoteRow(c) || (c.context === 'panel' && c.expect.command === 'comment.sheet.toggle')).length).toBe(31));
  for (const c of cases) {
    it(`${c.id}: ${c.keys.join(' ')} ${JSON.stringify(c.state ?? {})}`, () => {
      const km = new NavKeymap();
      let got: ReturnType<NavKeymap['feed']> = null;
      for (const k of c.keys) got = km.feed(toKey(k), c.context as NavContext, c.state ?? {});
      expect(got?.command ?? null).toBe(c.expect.command);
      if (c.expect.args) expect(got?.args).toEqual(c.expect.args);
      if (c.expect.notice) expect(got?.notice).toBe(true);
    });
  }
});

describe('NavKeymap', () => {
  const k = (key: string, o: Partial<KeyLike> = {}): KeyLike => ({ key, ctrlKey: false, metaKey: false, altKey: false, ...o });
  it('the editor keeps vim jumplist while it has jumps', () => {
    const km = new NavKeymap();
    expect(km.feed(k('o', { ctrlKey: true }), 'editor.normal', { jumps: true })).toBeNull();
    expect(km.feed(k('o', { ctrlKey: true }), 'editor.normal', { jumps: false })?.command).toBe('nav.back');
  });
  it('a chord expires', () => {
    let t = 0;
    const km = new NavKeymap(() => t);
    km.feed(k(' '), 'reader');
    t = 900;
    expect(km.feed(k('['), 'reader')).toBeNull();
  });
  it('the body row enters its editor; Esc in the panel editor reads again (SPEC-KEYMAP §4.13)', () => {
    const km = new NavKeymap();
    expect(km.feed(k('i'), 'panel', { row: 'body' })).toEqual({ command: 'project.item.edit', args: { mode: 'insert' } });
    expect(km.feed(k('a'), 'panel', { row: 'body' })).toEqual({ command: 'project.item.edit', args: { mode: 'append' } });
    expect(km.feed(k('Enter'), 'panel', { row: 'body' })?.command).toBe('project.item.edit');
    expect(km.feed(k('Enter'), 'panel', { row: 'field' })?.command).toBe('project.item.open');
    expect(km.feed(k('Escape'), 'editor.normal', { in_panel: true })?.command).toBe('panel.body.read');
    expect(km.feed(k('Escape'), 'editor.normal')).toBeNull();
  });
  it('ctrl-w L is unbound without a panel', () => {
    const km = new NavKeymap();
    km.feed(k('w', { ctrlKey: true }), 'projects2');
    expect(km.feed(k('L'), 'projects2', { panel: false })).toBeNull();
  });
});
