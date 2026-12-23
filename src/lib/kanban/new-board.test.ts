import { describe, it, expect } from 'vitest';
import { buildKanban, newBoardBody, parseKanban, serializeKanban, isKanbanText, NEW_BOARD_LANES } from './kanban.ts';
import { planKanban, type KanbanOp } from './kanban-edits.ts';
import { applyTextEdits } from '../text-diff.ts';
import { noteCreateInput } from '../fileops.ts';
import { planCreate } from '../fileops-plan.ts';
import { noteViewKind } from '../note-kind.ts';

// The server writes the frontmatter it is given and the body after one
// blank line (storage/fs WriteFrontmatter), so the file is:
const FILE_FM = '---\ncreated_at: x\nid: quadro\nkanban-plugin: board\ntitle: Quadro\nupdated_at: x\n---\n\n';

describe('new board (Novo quadro / Space n k)', () => {
  it('body = three empty pt-BR lanes + the plugin settings block, no frontmatter', () => {
    const body = newBoardBody();
    expect(body.startsWith('## A fazer\n')).toBe(true);
    expect(body).not.toMatch(/^---/);
    expect(body).toContain('%% kanban:settings\n```\n{"kanban-plugin":"board"}\n```\n%%');
    const b = parseKanban(body);
    expect(b.lanes.map((l) => l.title)).toEqual([...NEW_BOARD_LANES]);
    expect(b.lanes.every((l) => l.cards.length === 0)).toBe(true);
    expect(b.settings).not.toBeNull();
    expect(serializeKanban(b)).toBe(body);
  });

  it('buildKanban is the plugin frontmatter + the body', () => {
    const m = { lanes: [{ title: 'A', cards: [{ text: 'x' }] }] };
    expect(buildKanban(m)).toBe('---\n\nkanban-plugin: board\n\n---\n\n' + buildKanbanBodyOf(m));
  });

  it('the file the server writes is a board, as a whole and as the CRDT body', () => {
    const file = FILE_FM + newBoardBody();
    expect(isKanbanText(file)).toBe(true);
    expect(noteViewKind({ path: 'quadro.md', kind: 'markdown', frontmatter: { 'kanban-plugin': 'board' } })).toBe('kanban');
    expect(parseKanban(file).lanes.map((l) => l.title)).toEqual([...NEW_BOARD_LANES]);
  });

  it('a fresh board takes add / move / toggle / edit as minimal ranged edits', () => {
    let t = newBoardBody();
    const run = (op: KanbanOp) => (t = applyTextEdits(t, planKanban(parseKanban(t), op)));
    run({ type: 'addCard', lane: 0, index: 0, text: 'Primeiro' });
    run({ type: 'addCard', lane: 0, index: 1, text: 'Segundo' });
    run({ type: 'moveCard', lane: 0, card: 0, toLane: 1, toIndex: 0 });
    run({ type: 'toggleCard', lane: 1, card: 0 });
    run({ type: 'editCard', lane: 0, card: 0, text: 'Segundo editado' });
    const b = parseKanban(t);
    expect(b.lanes.map((l) => l.cards.map((c) => c.text))).toEqual([['Segundo editado'], ['Primeiro'], []]);
    expect(b.lanes[1].cards[0].checked).toBe(true);
    expect(t.endsWith('%% kanban:settings\n```\n{"kanban-plugin":"board"}\n```\n%%')).toBe(true);
    expect(serializeKanban(b)).toBe(t);
  });

  it('POST /notes input: frontmatter kanban-plugin + the default body', () => {
    expect(noteCreateInput('Quadro', '', 'kanban')).toEqual({ title: 'Quadro', body: newBoardBody(), frontmatter: { 'kanban-plugin': 'board' } });
    // A duplicated board keeps its body and format.
    expect(noteCreateInput('Q copy', '## X\n', 'kanban', 'basic')).toEqual({ title: 'Q copy', body: '## X\n', frontmatter: { 'kanban-plugin': 'basic' } });
    expect(noteCreateInput('n', '', undefined)).toEqual({ title: 'n', body: '' });
  });

  it('the board prompt plans a kanban note; .canvas is refused there', () => {
    expect(planCreate('proj', 'Sprint', true)).toEqual({ kind: 'note', title: 'Sprint', folder: 'proj', noteKind: 'kanban' });
    expect(planCreate('', 'a/Sprint', true)).toEqual({ kind: 'note', title: 'Sprint', folder: 'a', noteKind: 'kanban' });
    expect(planCreate('', 'x.canvas', true).kind).toBe('error');
    expect(planCreate('', 'Sprint')).toEqual({ kind: 'note', title: 'Sprint', folder: '' });
  });
});

function buildKanbanBodyOf(m: Parameters<typeof buildKanban>[0]): string {
  return buildKanban(m).replace('---\n\nkanban-plugin: board\n\n---\n\n', '');
}
