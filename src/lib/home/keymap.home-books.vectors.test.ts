// SPEC-KEYMAP conformance for Início (`home`):
// spec/vectors/keymap/keymap.cases.json, fed through the web HomeKeymap
// and mapped to command ids by the table below. The `books` context (the
// book switcher) is gone since LUMI-144.
//
// Skipped here: Space-leader sequences (the web still opens the palette
// on a lone Space and resolves `Space d h`… inside it — SPEC-KEYMAP §3
// transition). Skips without the spec submodule.

import { isNavVectorRow } from '../nav/vector-rows.ts';
import { describe, it, expect } from 'vitest';
import { HomeKeymap, type HomeAction } from './home-keymap.ts';
import type { KeyLike } from '../shell-keymap.ts';

interface Case {
  id: string;
  context: string;
  keys: string[];
  expect: { command: string | null; args?: Record<string, unknown>; pending?: string };
  clients?: string[];
  change?: string;
  changes_for?: string[];
}

const fromSubmodule = import.meta.glob('/spec/vectors/keymap/keymap.cases.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const fromUmbrella = import.meta.glob('../../../../spec/vectors/keymap/keymap.cases.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const doc = (Object.values(fromSubmodule)[0] ?? Object.values(fromUmbrella)[0]) as { cases: Case[] } | undefined;

const cases = (doc?.cases ?? []).filter(
  (c) => c.context === 'home' && (!c.clients || c.clients.includes('web')) && c.keys[0] !== '<Space>' && !isNavVectorRow(c),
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
function command(a: HomeAction | null): Got {
  if (!a) return { command: null };
  switch (a.kind) {
    case 'pending': return { command: 'pending' };
    case 'move': return a.n > 0 ? { command: 'cursor.down', args: { n: a.n } } : { command: 'cursor.up', args: { n: -a.n } };
    case 'top': return { command: 'cursor.top' };
    case 'bottom': return { command: 'cursor.bottom' };
    case 'halfPage': return { command: 'scroll.half', args: { n: a.dir } };
    case 'open': return { command: 'home.item.open' };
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
    case 'linkBook': return { command: 'books.link' };
    case 'accounts': return { command: 'accounts.open' };
    case 'moveBook': return { command: 'books.move', args: { dir: a.dir } };
    case 'hints': return { command: 'hints.start' };
    case 'menu': return { command: 'menu.open' };
    case 'prevBook': return { command: 'books.prev' };
    case 'nextBook': return { command: 'books.next' };
    default: return { command: `web:${a.kind}` };
  }
}

function run(c: Case): Got & { pending: string | null } {
  const km = new HomeKeymap(() => 0);
  let a: HomeAction | null = null;
  for (const k of c.keys) a = km.feed(toKey(k), false);
  return { ...command(a), pending: km.pending };
}

describe.skipIf(!doc)('keymap vectors: Início (web)', () => {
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
