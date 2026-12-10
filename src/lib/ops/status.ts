// Task statuses (docs/SPEC-PROJECTS.md §2, SPEC-LFM §3.4), port of
// lumi-spec go/ops/status.go: the per-book status registry
// ("marcações"), the checkbox parser shared by markdown tasks and board
// cards, and compound markers `[<status><modifier>]`.
//
// A checkbox is `[` + one status character + an optional modifier + `]`,
// followed by a space, a tab or the end of the string. The status is any
// BMP character other than a line break, `[` or `]`; the modifier is one
// of `!` `?` `*` (importante, dúvida, destaque). `[x!]` is done and
// important; `[ !]` is to-do and important. Compound markers are a lumi
// extension: Obsidian shows them as text.
//
// Offsets are UTF-16 code units (JS strings); a BMP status is always one
// unit, so `box + 1` is the end of the status character.
//
// This module is dependency-free (the renderer, the editor chunk and the
// planners all import it).

export type TaskStatusType = 'TODO' | 'IN_PROGRESS' | 'DONE' | 'CANCELLED' | 'NON_TASK';

export const STATUS_TYPES: readonly TaskStatusType[] = ['TODO', 'IN_PROGRESS', 'DONE', 'CANCELLED', 'NON_TASK'];

/** One entry of a book's registry (book_settings `task_statuses`). */
export interface TaskStatus {
  symbol: string;
  name: string;
  type: TaskStatusType | string;
  next: string;
  icon?: string;
  tone?: string;
}

/** A compound marker's second character. */
export interface TaskModifier {
  symbol: '!' | '?' | '*';
  name: string;
  icon: string;
  tone: string;
}

const st = (symbol: string, name: string, type: TaskStatusType, next: string, icon: string, tone: string): TaskStatus => ({ symbol, name, type, next, icon, tone });

/** The registry of a book that never chose one (Obsidian Tasks custom
 *  statuses + the Minimal/ITS alternate checkboxes). */
export const DEFAULT_TASK_STATUSES: readonly TaskStatus[] = Object.freeze([
  st(' ', 'A fazer', 'TODO', '/', 'circle', 'muted'), // [ ] → [/] → [x] (SPEC-QUADRO-VIVO §9.1)
  st('x', 'Feito', 'DONE', ' ', 'check', 'success'),
  st('/', 'Em andamento', 'IN_PROGRESS', 'x', 'half', 'accent'),
  st('-', 'Cancelado', 'CANCELLED', ' ', 'cancel', 'muted'),
  st('>', 'Adiado', 'TODO', 'x', 'forward', 'warning'),
  st('<', 'Agendado', 'TODO', 'x', 'calendar', 'info'),
  st('!', 'Importante', 'TODO', 'x', 'alert', 'danger'),
  st('?', 'Dúvida', 'TODO', 'x', 'question', 'warning'),
  st('*', 'Destaque', 'NON_TASK', '*', 'star', 'warning'),
  st('"', 'Citação', 'NON_TASK', '"', 'quote', 'muted'),
  st('i', 'Info', 'NON_TASK', 'i', 'info', 'info'),
  st('b', 'Marcador', 'NON_TASK', 'b', 'bookmark', 'accent'),
  st('I', 'Ideia', 'NON_TASK', 'I', 'idea', 'warning'),
  st('p', 'Prós', 'NON_TASK', 'p', 'thumbs-up', 'success'),
  st('c', 'Contras', 'NON_TASK', 'c', 'thumbs-down', 'danger'),
  st('l', 'Local', 'NON_TASK', 'l', 'pin', 'info'),
]);

/** The three modifiers of compound markers (fixed). */
export const TASK_MODIFIERS: readonly TaskModifier[] = Object.freeze([
  { symbol: '!', name: 'Importante', icon: 'alert', tone: 'danger' },
  { symbol: '?', name: 'Dúvida', icon: 'question', tone: 'warning' },
  { symbol: '*', name: 'Destaque', icon: 'star', tone: 'warning' },
]);

export function isModifier(c: string | undefined): c is '!' | '?' | '*' {
  return c === '!' || c === '?' || c === '*';
}

/** Done-ness: DONE and CANCELLED count as finished. */
export function statusDone(s: Pick<TaskStatus, 'type'>): boolean {
  return s.type === 'DONE' || s.type === 'CANCELLED';
}

/** NON_TASK markers are callout-like bullets (no checkbox semantics). */
export function statusIsTask(s: Pick<TaskStatus, 'type'>): boolean {
  return s.type !== 'NON_TASK';
}

/** A parsed `[s]` / `[sm]` marker; offsets are into the parsed string. */
export interface Checkbox {
  symbol: string;
  modifier: string;
  /** Offset of the status character. */
  box: number;
  /** Its length (always 1: BMP only). */
  boxLen: number;
  /** Just past `]`. */
  end: number;
}

/** Reads a checkbox starting at s[i] === '['. It must be followed by a
 *  space, a tab or the end of s. */
export function parseCheckbox(s: string, i: number): Checkbox | null {
  if (i >= s.length || s[i] !== '[') return null;
  if (i + 1 >= s.length) return null;
  const c = s.charCodeAt(i + 1);
  // Surrogates (non-BMP), line breaks and brackets are not statuses.
  if (c >= 0xd800 && c <= 0xdfff) return null;
  const ch = s[i + 1];
  if (ch === '\n' || ch === '\r' || ch === '[' || ch === ']') return null;
  let j = i + 2;
  let modifier = '';
  if (j < s.length && isModifier(s[j]) && j + 1 < s.length && s[j + 1] === ']') {
    modifier = s[j];
    j++;
  }
  if (j >= s.length || s[j] !== ']') return null;
  j++;
  if (j < s.length && s[j] !== ' ' && s[j] !== '\t') return null;
  return { symbol: ch, modifier, box: i + 1, boxLen: 1, end: j };
}

/** A lookup over a registry. */
export class StatusSet {
  readonly list: readonly TaskStatus[];
  private bySym = new Map<string, TaskStatus>();

  constructor(list?: readonly TaskStatus[] | null) {
    this.list = list && list.length ? list : DEFAULT_TASK_STATUSES;
    for (const s of this.list) if (!this.bySym.has(s.symbol)) this.bySym.set(s.symbol, s);
  }

  /** Resolves a symbol. `X` falls back to `x` (GFM); an unknown symbol is
   *  a TODO named after itself that advances to `x` (Obsidian Tasks). */
  of(sym: string): TaskStatus {
    const s = this.bySym.get(sym);
    if (s) return s;
    if (sym === 'X') {
      const x = this.bySym.get('x');
      if (x) return { ...x, symbol: 'X' };
    }
    return { symbol: sym, name: sym, type: 'TODO', next: 'x' };
  }

  /** Whether sym is in the registry (or is the GFM `X`). */
  known(sym: string): boolean {
    return this.bySym.has(sym) || sym === 'X';
  }

  /** What task.toggle writes: the first DONE (`x`) / first TODO (space). */
  doneSymbol(): string {
    return this.firstOf('DONE', 'x');
  }
  todoSymbol(): string {
    return this.firstOf('TODO', ' ');
  }

  private firstOf(type: string, def: string): string {
    const d = this.bySym.get(def);
    if (d && d.type === type) return def;
    for (const s of this.list) if (s.type === type) return s.symbol;
    return def;
  }
}

export const DEFAULT_STATUS_SET = new StatusSet(null);

const setCache = new WeakMap<readonly TaskStatus[], StatusSet>();

/** The StatusSet of a registry (cached per array; null/empty = defaults). */
export function statusSetOf(list?: readonly TaskStatus[] | null): StatusSet {
  if (!list || !list.length) return DEFAULT_STATUS_SET;
  let s = setCache.get(list);
  if (!s) setCache.set(list, (s = new StatusSet(list)));
  return s;
}

/** The status part of reads: present only for non-plain markers. */
export interface StatusView {
  symbol: string;
  type: string;
  modifier?: string;
}

export function statusView(set: StatusSet, sym: string, mod: string): StatusView | undefined {
  if (mod === '' && (sym === ' ' || sym === 'x' || sym === 'X')) return undefined;
  const v: StatusView = { symbol: sym, type: set.of(sym).type };
  if (mod) v.modifier = mod;
  return v;
}

// ---- closing statuses (SPEC-PROJECTS §1, SPEC-DATES §3.2) ---------------------

/** The frontmatter statuses that close a note (an issue, an epic, a
 *  milestone, any dated note of the agenda), compared folded. */
const closedWords = new Set([
  'done', 'closed', 'feito', 'feita',
  'concluido', 'concluida', 'fechado', 'fechada',
  'resolvido', 'resolvida',
  'cancelado', 'cancelada', 'canceled', 'cancelled',
  'arquivado', 'arquivada',
]);

/** A status compared case- and accent-insensitively: NFD without its
 *  combining marks, lowercased, trimmed (go/ops FoldStatus). */
export function foldStatus(s: string): string {
  return s.trim().normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/** Whether a note's frontmatter status closes it: a closing word, or the
 *  last (Complete) lane of its project's workflow (folded alike). */
export function statusCloses(status: string, workflow: string[] | null): boolean {
  const f = foldStatus(status);
  if (f === '') return false;
  if (closedWords.has(f)) return true;
  return !!workflow && workflow.length > 0 && foldStatus(workflow[workflow.length - 1]) === f;
}
