// SPEC-KEYMAP §8.1 gating of the note-board QV rows (SPEC-QUADRO-VIVO §12)
// the web implements in the key layer (kanban-keys.ts). Rows decided by
// the board itself (BR `m`, `K` with a card, `Tab`, `C`, `g h`) are pinned
// in structured.keyboard.svelte.test.ts or still list web in changes_for.
import { describe, expect, it } from 'vitest';
import { KanbanKeys, type KanbanKeyAction } from './kanban-keys.ts';

interface Case {
  id: string;
  context: string;
  keys: string[];
  expect: { command: string | null };
  change?: string;
  changes_for?: string[];
}
const a = import.meta.glob('/spec/vectors/keymap/keymap.cases.json', { eager: true, import: 'default' });
const b = import.meta.glob('../../../../spec/vectors/keymap/keymap.cases.json', { eager: true, import: 'default' });
const doc = (Object.values(a)[0] ?? Object.values(b)[0]) as { cases: Case[] } | undefined;

/** The key layer's actions as keymap command ids. */
const COMMAND: Partial<Record<KanbanKeyAction['kind'], string>> = { advance: 'card.advance', cancel: 'task.cancel', pick: 'board.card.pick', undo: 'history.undo', redo: 'history.redo' };
const KEY_LAYER = new Set(['card.advance', 'task.cancel', 'board.card.pick', 'history.undo', 'cursor.top', 'cursor.bottom']);
const cases = (doc?.cases ?? []).filter((c) => c.change === 'QV' && (c.context === 'board.read' || c.context === 'board.edit') && KEY_LAYER.has(c.expect.command ?? '') && !(c.context === 'board.read' && c.keys.join('') === 'm'));

function command(a: KanbanKeyAction | null, key: string): string | null {
  if (!a) return null;
  if (a.kind === 'cursor') return key === 'G' ? 'cursor.bottom' : key === 'g' ? 'cursor.top' : 'cursor';
  return COMMAND[a.kind] ?? a.kind;
}

describe.skipIf(!doc)('keymap vectors: note board QV rows (web, kanban-keys)', () => {
  it('has cases to run', () => expect(cases.length).toBeGreaterThan(5));
  for (const c of cases) {
    it(`${c.id}: ${c.keys.join(' ')}`, () => {
      expect(c.changes_for ?? []).not.toContain('web');
      const k = new KanbanKeys();
      let got: KanbanKeyAction | null = null;
      let last = '';
      for (const key of c.keys) {
        got = k.feed({ key }, { lane: 0, card: 1 }, [3, 2]);
        last = key;
      }
      expect(command(got, last)).toBe(c.expect.command);
    });
  }
});
