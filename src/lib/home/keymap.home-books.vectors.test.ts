// SPEC-KEYMAP conformance for Início (`home`) and the books level
// (`books`): spec/vectors/keymap/keymap.cases.json, fed through the web
// keymaps (HomeKeymap, and ShellKeymap 'explorer' as the books level
// uses it) and mapped to command ids by the table below.
//
// Skipped here: Space-leader sequences (the web still opens the palette
// on a lone Space and resolves `Space d h`… inside it — SPEC-KEYMAP §3
// transition). Skips without the spec submodule.

import { describe, it, expect } from 'vitest';
import { HomeKeymap, type HomeAction } from './home-keymap.ts';
import { ShellKeymap, type KeyLike } from '../shell-keymap.ts';

interface Case {
  id: string;
  context: string;
  keys: string[];
  expect: { command: string | null; args?: Record<string, unknown>; pending?: string };
  clients?: string[];
}

const fromSubmodule = import.meta.glob('/spec/vectors/keymap/keymap.cases.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const fromUmbrella = import.meta.glob('../../../../spec/vectors/keymap/keymap.cases.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const doc = (Object.values(fromSubmodule)[0] ?? Object.values(fromUmbrella)[0]) as { cases: Case[] } | undefined;

// HOME3 (2026-12-06) removed these Início keys; the shared vectors still
// carry them until spec/ catches up, so the web side skips them.
const REMOVED_BY_HOME3 = new Set(['km.home._3c_Tab_3e_', 'km.home._3c_S_2d_Tab_3e_', 'km.home.x', 'km.home.b', 'km.home.gS', 'km.home.u', 'km.home..']);
const cases = (doc?.cases ?? []).filter(
  (c) => (c.context === 'home' || c.context === 'books') && (!c.clients || c.clients.includes('web')) && c.keys[0] !== '<Space>' && !REMOVED_BY_HOME3.has(c.id),
);

function toKey(k: string): KeyLike {
  const base = { ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };
  const named: Record<string, string> = { '<CR>': 'Enter', '<Esc>': 'Escape', '<Tab>': 'Tab', '<BS>': 'Backspace', '<Space>': ' ', '<Down>': 'ArrowDown', '<Up>': 'ArrowUp' };
  if (named[k]) return { ...base, key: named[k] };
  if (k === '<S-Tab>') return { ...base, key: 'Tab', shiftKey: true };
  if (k === '<S-F10>') return { ...base, key: 'F10', shiftKey: true };
  const m = /^<C-(.)>$/.exec(k);
  if (m) return { ...base, key: m[1], ctrlKey: true };
  return { ...base, key: k };
}

type Got = { command: string | null; args?: Record<string, unknown> };

/** Web action → SPEC-KEYMAP command id (one table, SPEC-KEYMAP §8.1). */
function command(a: HomeAction | null, ctx: 'home' | 'books'): Got {
  if (!a) return { command: null };
  switch (a.kind) {
    case 'pending': return { command: 'pending' };
    case 'move': return a.n > 0 ? { command: 'cursor.down', args: { n: a.n } } : { command: 'cursor.up', args: { n: -a.n } };
    case 'top': return { command: 'cursor.top' };
    case 'bottom': return { command: 'cursor.bottom' };
    case 'halfPage': return { command: 'scroll.half', args: { n: a.dir } };
    case 'open': return { command: ctx === 'home' ? 'home.item.open' : 'explorer.enter' };
    case 'parent': return { command: 'explorer.parent' };
    case 'clearOrBack': return { command: 'explorer.back' };
    case 'filter': return { command: 'explorer.filter' };
    case 'nextMatch': return { command: 'explorer.match.next' };
    case 'prevMatch': return { command: 'explorer.match.prev' };
    case 'book': return { command: 'books.goto', args: { n: a.n } };
    case 'picker': return { command: 'books.open' };
    case 'refresh': return { command: 'explorer.refresh' };
    case 'palette': return { command: 'palette.open' };
    case 'settings': return { command: 'settings.open' };
    case 'help': return { command: 'help.open' };
    case 'split': return { command: 'explorer.open.split', args: { dir: 'vertical' } };
    case 'agenda': return { command: 'agenda.open' };
    case 'newBook': return { command: 'books.create' };
    case 'hints': return { command: 'hints.start' };
    case 'menu': return { command: 'menu.open' };
    case 'prevBook': return { command: 'books.prev' };
    case 'nextBook': return { command: 'books.next' };
    default: return { command: `web:${a.kind}` };
  }
}

function run(c: Case): Got & { pending: string | null } {
  if (c.context === 'home') {
    const km = new HomeKeymap(() => 0);
    let a: HomeAction | null = null;
    for (const k of c.keys) a = km.feed(toKey(k), false);
    return { ...command(a, 'home'), pending: km.pending };
  }
  // The books level: the explorer keymap; Enter is read by the overlay
  // itself (FxController.onKey) as `open`.
  const km = new ShellKeymap(() => 0);
  let a: HomeAction | null = null;
  for (const k of c.keys) a = k === '<CR>' ? { kind: 'open' } : km.feed(toKey(k), 'explorer', false);
  return { ...command(a, 'books'), pending: km.pending };
}

describe.skipIf(!doc)('keymap vectors: Início and the books level (web)', () => {
  it('has cases to run', () => {
    expect(cases.length).toBeGreaterThan(20);
  });
  for (const c of cases) {
    it(c.id, () => {
      const got = run(c);
      expect(got.command).toBe(c.expect.command);
      if (c.expect.args) expect(got.args).toEqual(c.expect.args);
      if (c.expect.command === 'pending' && c.expect.pending) expect(got.pending).toBe(c.expect.pending);
    });
  }
});
