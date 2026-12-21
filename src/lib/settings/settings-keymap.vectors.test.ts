// SPEC-KEYMAP §4.7 conformance for the `settings` context: the web gates
// every case (spec/vectors/keymap/keymap.cases.json). Skips without spec/.

import { isNavVectorRow } from '../nav/vector-rows.ts';
import { describe, expect, it } from 'vitest';
import type { KeyLike } from '../shell-keymap.ts';
import { SettingsKeymap, type SettingsAction } from './settings-keymap.ts';

interface Case {
  id: string;
  context: string;
  keys: string[];
  state?: { stepper?: boolean; book?: boolean };
  expect: { command: string | null; args?: Record<string, unknown>; pending?: string };
  clients?: string[];
  change?: string;
  changes_for?: string[];
}

const a = import.meta.glob('/spec/vectors/keymap/keymap.cases.json', { eager: true, import: 'default' });
const b = import.meta.glob('../../../../spec/vectors/keymap/keymap.cases.json', { eager: true, import: 'default' });
const doc = (Object.values(a)[0] ?? Object.values(b)[0]) as { cases: Case[] } | undefined;
const cases = (doc?.cases ?? []).filter((c) => c.context === 'settings' && (!c.clients || c.clients.includes('web')) && !isNavVectorRow(c));

function toKey(k: string): KeyLike {
  const base = { ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };
  const named: Record<string, string> = { '<CR>': 'Enter', '<Esc>': 'Escape', '<Tab>': 'Tab', '<Space>': ' ', '<Down>': 'ArrowDown', '<Up>': 'ArrowUp', '<Left>': 'ArrowLeft', '<Right>': 'ArrowRight' };
  if (named[k]) return { ...base, key: named[k]! };
  if (k === '<S-Tab>') return { ...base, key: 'Tab', shiftKey: true };
  const m = /^<C-(.)>$/.exec(k);
  if (m) return { ...base, key: m[1]!, ctrlKey: true };
  return { ...base, key: k };
}

type Got = { command: string | null; args?: Record<string, unknown> };
/** Web action → SPEC-KEYMAP command id (one table, SPEC-KEYMAP §8.1). */
function command(x: SettingsAction | null): Got {
  if (!x) return { command: null };
  switch (x.kind) {
    case 'pending': return { command: 'pending' };
    case 'move': return x.n > 0 ? { command: 'cursor.down', args: { n: x.n } } : { command: 'cursor.up', args: { n: -x.n } };
    case 'top': return { command: 'cursor.top' };
    case 'bottom': return { command: 'cursor.bottom' };
    case 'half': return { command: 'scroll.half', args: { n: x.dir } };
    case 'sections': return { command: 'settings.sections.focus' };
    case 'change': return { command: 'settings.change' };
    case 'step': return { command: 'settings.step', args: { n: x.n } };
    case 'filter': return { command: 'explorer.filter' };
    case 'next': return { command: 'explorer.match.next' };
    case 'prev': return { command: 'explorer.match.prev' };
    case 'undo': return { command: 'settings.undo' };
    case 'redo': return { command: 'settings.redo' };
    case 'reset': return { command: 'settings.reset' };
    case 'scope': return { command: 'settings.scope', args: { n: x.n } };
    case 'tab': return { command: 'settings.tab', args: { n: x.n } };
    case 'tabStep': return { command: x.dir > 0 ? 'settings.tab.next' : 'settings.tab.prev' };
    case 'back': return { command: 'settings.back' };
    case 'palette': return { command: 'palette.open' };
    case 'cmdline': return { command: 'cmdline.open' };
    case 'help': return { command: 'help.open' };
  }
}

describe.skipIf(!doc)('keymap vectors: settings screen (web, enforced)', () => {
  it('has cases to run', () => expect(cases.length).toBeGreaterThan(40));
  for (const c of cases) {
    it(`${c.keys.join(' ')} ${JSON.stringify(c.state ?? {})}`, () => {
      const km = new SettingsKeymap();
      let x: SettingsAction | null = null;
      for (const k of c.keys) x = km.feed(toKey(k), { stepper: c.state?.stepper === true, book: c.state?.book === true });
      const got = command(x);
      expect(got.command).toBe(c.expect.command);
      if (c.expect.args) expect(got.args).toEqual(c.expect.args);
      if (c.expect.command === 'pending' && c.expect.pending) expect(km.pending).toBe(c.expect.pending);
    });
  }
});
