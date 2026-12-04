// The table commands as data (SPEC-KEYMAP §4.2): the `Space |` chords,
// the grid menu labels (pt-BR) and the `:table` ex form. Kept apart
// from the planner (lib/table-ops.ts) so the shell's keymap code can
// list them without pulling the planner into the shell bundle.

import te from './i18n/catalog/editorShell.ts';

export type Align = 'none' | 'left' | 'center' | 'right';

export type TableCommand =
  | { id: 'table.format' }
  | { id: 'table.row.add'; where: 'above' | 'below' }
  | { id: 'table.row.delete' }
  | { id: 'table.row.duplicate' }
  | { id: 'table.row.move'; dir: 'up' | 'down' }
  | { id: 'table.col.add'; where: 'left' | 'right' }
  | { id: 'table.col.delete' }
  | { id: 'table.col.move'; dir: 'left' | 'right' }
  | { id: 'table.align'; align: Align }
  | { id: 'table.sort'; order: 'asc' | 'desc' };

/** `Space |` + key (SPEC-KEYMAP §4.2) → command, or null. */
export const TABLE_CHORDS: Readonly<Record<string, TableCommand>> = {
  o: { id: 'table.row.add', where: 'below' },
  O: { id: 'table.row.add', where: 'above' },
  d: { id: 'table.row.delete' },
  y: { id: 'table.row.duplicate' },
  j: { id: 'table.row.move', dir: 'down' },
  k: { id: 'table.row.move', dir: 'up' },
  a: { id: 'table.col.add', where: 'right' },
  i: { id: 'table.col.add', where: 'left' },
  D: { id: 'table.col.delete' },
  l: { id: 'table.col.move', dir: 'right' },
  h: { id: 'table.col.move', dir: 'left' },
  '<': { id: 'table.align', align: 'left' },
  '=': { id: 'table.align', align: 'center' },
  '>': { id: 'table.align', align: 'right' },
  s: { id: 'table.sort', order: 'asc' },
  S: { id: 'table.sort', order: 'desc' },
  f: { id: 'table.format' },
};

/** Menu entries (grid menu, palette, legend); labels follow the language. */
export const TABLE_MENU: ReadonlyArray<{ key: string; label: string; cmd: TableCommand; group: 'linha' | 'coluna' | 'tabela' }> = [
  { key: 'O', get label() { return te.table.rowAbove; }, cmd: TABLE_CHORDS.O, group: 'linha' },
  { key: 'o', get label() { return te.table.rowBelow; }, cmd: TABLE_CHORDS.o, group: 'linha' },
  { key: 'y', get label() { return te.table.rowDuplicate; }, cmd: TABLE_CHORDS.y, group: 'linha' },
  { key: 'k', get label() { return te.table.rowUp; }, cmd: TABLE_CHORDS.k, group: 'linha' },
  { key: 'j', get label() { return te.table.rowDown; }, cmd: TABLE_CHORDS.j, group: 'linha' },
  { key: 'd', get label() { return te.table.rowDelete; }, cmd: TABLE_CHORDS.d, group: 'linha' },
  { key: 'i', get label() { return te.table.colLeft; }, cmd: TABLE_CHORDS.i, group: 'coluna' },
  { key: 'a', get label() { return te.table.colRight; }, cmd: TABLE_CHORDS.a, group: 'coluna' },
  { key: 'h', get label() { return te.table.colMoveLeft; }, cmd: TABLE_CHORDS.h, group: 'coluna' },
  { key: 'l', get label() { return te.table.colMoveRight; }, cmd: TABLE_CHORDS.l, group: 'coluna' },
  { key: 'D', get label() { return te.table.colDelete; }, cmd: TABLE_CHORDS.D, group: 'coluna' },
  { key: '<', get label() { return te.table.alignLeft; }, cmd: TABLE_CHORDS['<'], group: 'coluna' },
  { key: '=', get label() { return te.table.alignCenter; }, cmd: TABLE_CHORDS['='], group: 'coluna' },
  { key: '>', get label() { return te.table.alignRight; }, cmd: TABLE_CHORDS['>'], group: 'coluna' },
  { key: 's', get label() { return te.table.sortAsc; }, cmd: TABLE_CHORDS.s, group: 'tabela' },
  { key: 'S', get label() { return te.table.sortDesc; }, cmd: TABLE_CHORDS.S, group: 'tabela' },
  { key: 'f', get label() { return te.table.format; }, cmd: TABLE_CHORDS.f, group: 'tabela' },
];

/** Ex form `:table <id> [arg]` → command (null: unknown). */
export function parseTableEx(arg: string): TableCommand | null {
  const [id, a] = arg.trim().split(/\s+/);
  const c = Object.values(TABLE_CHORDS).find((x) => x.id === id && (a === undefined || (Object.values(x).slice(1) as string[]).includes(a)));
  return c ?? null;
}

/** The ex form of a command (leader maps). */
export function tableExOf(cmd: TableCommand): string {
  const arg = Object.entries(cmd).find(([k]) => k !== 'id')?.[1];
  return arg ? `${cmd.id} ${arg}` : cmd.id;
}
