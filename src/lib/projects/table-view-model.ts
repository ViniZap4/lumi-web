// The generic "visão de tabela" (SPEC-PROJECTS §4.5): a note whose
// frontmatter says `lumi-view: table` and `columns: [...]` shows the
// frontmatter of the notes of a folder as a table. The definition is
// read-only here (edited in Source); the table never writes.
//
// Source folder: the note's own folder. A hand-written `folder:` key
// (book-relative) overrides it; `folder` is NOT in the ops meta
// allow-list (SPEC-OPS §4.3), so lumi never writes it — it is only read.
// Subfolders are included; the view note itself is not a row.

export interface TableDef {
  folder: string;
  columns: string[];
}

export const DEFAULT_COLUMNS = ['title', 'status', 'tags', 'updated_at'];

const COL = /^[A-Za-z0-9_.-]{1,64}$/;

function dirOf(p: string): string {
  const i = p.lastIndexOf('/');
  return i < 0 ? '' : p.slice(0, i);
}

/** Whether a frontmatter declares the table view. */
export function isTableView(fm: Record<string, unknown> | null | undefined): boolean {
  return !!fm && String(fm['lumi-view'] ?? '').trim().toLowerCase() === 'table';
}

/** The definition of a table note (columns validated, max 16). */
export function tableDef(fm: Record<string, unknown> | null | undefined, notePath: string): TableDef {
  let cols: string[] = [];
  const raw = fm?.columns;
  if (Array.isArray(raw)) cols = raw.map((c) => String(c).trim());
  else if (typeof raw === 'string') cols = raw.split(',').map((c) => c.trim());
  cols = [...new Set(cols.filter((c) => COL.test(c)))].slice(0, 16);
  if (!cols.length) cols = DEFAULT_COLUMNS;
  let folder = dirOf(notePath);
  const f = fm?.folder;
  if (typeof f === 'string' && f.trim() && !f.includes('..')) folder = f.trim().replace(/^\/+|\/+$/g, '');
  return { folder, columns: cols };
}

/** Paths of the notes the table lists (markdown, under the folder). */
export function tableSources(paths: readonly string[], def: TableDef, self: string): string[] {
  const pre = def.folder ? def.folder + '/' : '';
  return paths.filter((p) => p !== self && p.startsWith(pre) && /\.md$/i.test(p)).sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
}

/** A frontmatter value as cell text: lists joined, links shown by label. */
export function cellOf(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (Array.isArray(v)) return v.map(cellOf).filter(Boolean).join(', ');
  if (typeof v === 'object') return JSON.stringify(v);
  const s = String(v);
  const md = /^\[([^\]]*)\]\([^)]*\)$/.exec(s.trim());
  if (md) return md[1];
  const wl = /^\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]$/.exec(s.trim());
  if (wl) return wl[2] ?? wl[1].split('/').pop()!;
  return s;
}

export interface TableRow {
  id: string;
  path: string;
  cells: Record<string, string>;
}

/** One row: `title` falls back to the file name, `path`/`name` are virtual. */
export function rowOf(id: string, path: string, fm: Record<string, unknown> | null, cols: readonly string[], extra: { updated_at?: string; title?: string } = {}): TableRow {
  const cells: Record<string, string> = {};
  const name = (path.split('/').pop() ?? path).replace(/\.md$/i, '');
  for (const c of cols) {
    let v: unknown = fm?.[c];
    if (v === undefined) {
      if (c === 'title') v = extra.title ?? name;
      else if (c === 'name') v = name;
      else if (c === 'path') v = path;
      else if (c === 'updated_at') v = extra.updated_at?.slice(0, 10);
    }
    cells[c] = cellOf(v);
  }
  return { id, path, cells };
}

/** Sort rows by a column (numeric-aware, empty last). */
export function sortRows(rows: readonly TableRow[], col: string, dir: 1 | -1): TableRow[] {
  return [...rows].sort((a, b) => {
    const x = a.cells[col] ?? '';
    const y = b.cells[col] ?? '';
    if (!x !== !y) return !x ? 1 : -1;
    return dir * x.localeCompare(y, 'pt-BR', { numeric: true, sensitivity: 'base' }) || a.path.localeCompare(b.path);
  });
}

/** Column header label (pt-BR for the usual keys). */
export function columnLabel(c: string): string {
  const L: Record<string, string> = {
    title: 'Título', status: 'Status', assignee: 'Responsável', est: 'Est', due: 'Prazo', start: 'Início', target: 'Alvo',
    priority: 'Prioridade', labels: 'Rótulos', tags: 'Tags', epic: 'Épico', milestone: 'Marco', sprint: 'Sprint',
    owner: 'Dono', updated_at: 'Atualizada', name: 'Nome', path: 'Caminho',
  };
  return L[c] ?? c;
}
