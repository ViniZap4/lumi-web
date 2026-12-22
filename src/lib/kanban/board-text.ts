// What the shell needs of a kanban board: is this note one, and the text of a
// new one. The parser is in kanban.ts, out of the shell; it re-exports these.

export type KanbanFormat = 'board' | 'basic';

export interface Line {
  start: number;
  /** Content end (before `\r\n` / `\n`). */
  cEnd: number;
  /** After the line break. */
  end: number;
  s: string;
}

export function splitLines(text: string): Line[] {
  const out: Line[] = [];
  let i = 0;
  while (i < text.length) {
    const nl = text.indexOf('\n', i);
    const end = nl < 0 ? text.length : nl + 1;
    let cEnd = nl < 0 ? text.length : nl;
    if (cEnd > i && text.charCodeAt(cEnd - 1) === 13) cEnd--;
    out.push({ start: i, cEnd, end, s: text.slice(i, cEnd) });
    i = end;
  }
  return out;
}

export const FM_OPEN = /^---[ \t]*$/;
export const FM_CLOSE = /^(?:---|\.\.\.)[ \t]*$/;

/** `kanban-plugin: board|basic` from frontmatter text or a frontmatter object. */
export function kanbanFormatOf(fm: string | Record<string, unknown> | null | undefined): KanbanFormat | null {
  if (!fm) return null;
  if (typeof fm === 'string') {
    const m = /^kanban-plugin:[ \t]*['"]?(board|basic)['"]?[ \t]*$/m.exec(fm);
    return m ? (m[1] as KanbanFormat) : null;
  }
  const v = fm['kanban-plugin'];
  return v === 'board' || v === 'basic' ? v : null;
}

/** Whether a full markdown file is a kanban board. */
export function isKanbanText(text: string): boolean {
  const ls = splitLines(text);
  if (!ls.length || !FM_OPEN.test(ls[0].s)) return false;
  for (let i = 1; i < ls.length; i++) {
    if (FM_CLOSE.test(ls[i].s)) return kanbanFormatOf(text.slice(ls[1]?.start ?? 0, ls[i].start)) !== null;
  }
  return false;
}

// ---- building fresh boards ---------------------------------------------------

export interface KanbanModelCard {
  text: string;
  checked?: boolean;
}
export interface KanbanModelLane {
  title: string;
  complete?: boolean;
  cards: KanbanModelCard[];
}
export interface KanbanModel {
  format?: KanbanFormat;
  lanes: KanbanModelLane[];
  /** Settings JSON for the `%% kanban:settings %%` block (default: {"kanban-plugin": format}). */
  settings?: Record<string, unknown> | null;
}

/** One card's lines, in plugin style (continuation lines indented). */
export function cardLines(text: string, checked = false, marker = '-', indent = '\t', eol = '\n'): string {
  const [first, ...rest] = text.replace(/\r\n?/g, '\n').split('\n');
  return [`${marker} [${checked ? 'x' : ' '}] ${first}`, ...rest.map((r) => indent + r)].join(eol);
}

/** A new board file in the layout the obsidian-kanban plugin writes. */
export function buildKanban(model: KanbanModel): string {
  return `---\n\nkanban-plugin: ${model.format ?? 'board'}\n\n---\n\n` + buildKanbanBody(model);
}

/** Lanes the "new board" command starts with (pt-BR UI copy). */
export const NEW_BOARD_LANES = ['A fazer', 'Fazendo', 'Feito'] as const;

/** The body of a new board, without frontmatter: what POST /notes sends
 *  as `body` next to `frontmatter: {"kanban-plugin": "board"}` (the
 *  server writes the frontmatter; a body never carries its own). */
export function newBoardBody(lanes: readonly string[] = NEW_BOARD_LANES): string {
  return buildKanbanBody({ lanes: lanes.map((title) => ({ title, cards: [] })) });
}

/** A board's text after the frontmatter, in the plugin's layout. */
export function buildKanbanBody(model: KanbanModel): string {
  const format = model.format ?? 'board';
  let out = '';
  for (const lane of model.lanes) {
    out += `## ${lane.title}\n\n`;
    if (lane.complete) out += '**Complete**\n';
    for (const c of lane.cards) out += cardLines(c.text, !!c.checked) + '\n';
    out += '\n\n';
  }
  const settings = model.settings === undefined ? { 'kanban-plugin': format } : model.settings;
  if (settings) out += `\n\n%% kanban:settings\n\`\`\`\n${JSON.stringify(settings)}\n\`\`\`\n%%`;
  return out;
}
