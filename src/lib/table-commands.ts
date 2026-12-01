// The table commands as data (SPEC-KEYMAP §4.2): the `Space |` chords,
// the grid menu labels (pt-BR) and the `:table` ex form. Kept apart
// from the planner (lib/table-ops.ts) so the shell's keymap code can
// list them without pulling the planner into the shell bundle.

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

/** pt-BR menu entries (grid menu, palette, legend). */
export const TABLE_MENU: ReadonlyArray<{ key: string; label: string; cmd: TableCommand; group: 'linha' | 'coluna' | 'tabela' }> = [
  { key: 'O', label: 'Linha acima', cmd: TABLE_CHORDS.O, group: 'linha' },
  { key: 'o', label: 'Linha abaixo', cmd: TABLE_CHORDS.o, group: 'linha' },
  { key: 'y', label: 'Duplicar linha', cmd: TABLE_CHORDS.y, group: 'linha' },
  { key: 'k', label: 'Mover linha para cima', cmd: TABLE_CHORDS.k, group: 'linha' },
  { key: 'j', label: 'Mover linha para baixo', cmd: TABLE_CHORDS.j, group: 'linha' },
  { key: 'd', label: 'Apagar linha', cmd: TABLE_CHORDS.d, group: 'linha' },
  { key: 'i', label: 'Coluna à esquerda', cmd: TABLE_CHORDS.i, group: 'coluna' },
  { key: 'a', label: 'Coluna à direita', cmd: TABLE_CHORDS.a, group: 'coluna' },
  { key: 'h', label: 'Mover coluna para a esquerda', cmd: TABLE_CHORDS.h, group: 'coluna' },
  { key: 'l', label: 'Mover coluna para a direita', cmd: TABLE_CHORDS.l, group: 'coluna' },
  { key: 'D', label: 'Apagar coluna', cmd: TABLE_CHORDS.D, group: 'coluna' },
  { key: '<', label: 'Alinhar à esquerda', cmd: TABLE_CHORDS['<'], group: 'coluna' },
  { key: '=', label: 'Centralizar', cmd: TABLE_CHORDS['='], group: 'coluna' },
  { key: '>', label: 'Alinhar à direita', cmd: TABLE_CHORDS['>'], group: 'coluna' },
  { key: 's', label: 'Ordenar A→Z', cmd: TABLE_CHORDS.s, group: 'tabela' },
  { key: 'S', label: 'Ordenar Z→A', cmd: TABLE_CHORDS.S, group: 'tabela' },
  { key: 'f', label: 'Formatar tabela', cmd: TABLE_CHORDS.f, group: 'tabela' },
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
