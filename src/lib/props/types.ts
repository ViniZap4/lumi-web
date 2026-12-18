// Typed properties (docs/SPEC-PROPRIEDADES.md): which editor a frontmatter
// key gets (`propResolve`: built-in issue fields, the book's `properties:`
// schema, well-known keys, inference from the value), how a note reference
// reads (`noteRef`) and how a typed date reads (`parseDateInput`). Pure; a
// port of lumi-spec go/ops/props.go held to spec/vectors/props.

import { HIDDEN_PROP_KEYS, META_KEYS, userPropKey } from '../ops/meta.ts';

export type PropType =
  | 'text' | 'number' | 'date' | 'datetime' | 'checkbox' | 'list' | 'tags' | 'select' | 'multiselect' | 'person' | 'note' | 'status'
  /** An issue's external links (SPEC-PROJECTS §3.4): built-in only, written by issue.link.add / issue.link.remove. */
  | 'links'
  | 'raw' | 'hidden';

export interface PropDesc {
  type: PropType;
  /** A list of persons or notes (multiselect, list and tags are lists by type). */
  multi?: boolean;
  source: 'builtin' | 'schema' | 'known' | 'inferred' | 'default';
  /** A select's fixed set (schema), or `registry:<name>`. */
  options?: string[];
  /** Shown, never edited here. */
  readonly?: boolean;
}

export interface PropCtx {
  issue?: boolean;
  schema?: Record<string, unknown> | null;
  notes?: readonly string[];
}

/** The types a schema may name. */
export const PROP_TYPES: readonly PropType[] = ['text', 'number', 'date', 'datetime', 'checkbox', 'list', 'tags', 'select', 'multiselect', 'person', 'note'];


const ISSUE: Record<string, Omit<PropDesc, 'source'>> = {
  status: { type: 'status', options: ['registry:issue_statuses'] },
  type: { type: 'select', options: ['registry:issue_types'] },
  priority: { type: 'select', options: ['registry:priority'] },
  assignee: { type: 'person' },
  start: { type: 'date' },
  due: { type: 'date' },
  target: { type: 'date' },
  labels: { type: 'tags' },
  parent: { type: 'note' },
  epic: { type: 'note' },
  cycle: { type: 'note' },
  release: { type: 'note' },
  projects: { type: 'note', multi: true },
  est: { type: 'number' },
  links: { type: 'links' },
};

/** The built-in issue fields, in display order. */
export const ISSUE_FIELDS: readonly string[] = ['status', 'type', 'priority', 'assignee', 'projects', 'parent', 'cycle', 'release', 'est', 'start', 'due', 'labels'];

/** The op that writes a property (SPEC-PROPRIEDADES §4). */
export type PropRoute = 'issue.set' | 'issue.link' | 'note.meta.set';

/** The built-in issue fields `issue.set` writes (projects.model 2).
 *  `target` and `epic` resolve as built-ins but belong to model 1. */
const ISSUE_SET = new Set(['status', 'type', 'priority', 'assignee', 'start', 'due', 'labels', 'parent', 'cycle', 'release', 'projects', 'est']);

/** PropRoute: `issue.set` for the built-in fields it takes on an issue,
 *  `issue.link` (issue.link.add / issue.link.remove, one op per link) for
 *  an issue's `links`, `note.meta.set` for every other key. */
export function propRoute(key: string, issue: boolean): PropRoute {
  if (issue && ISSUE_SET.has(key)) return 'issue.set';
  if (issue && key === 'links') return 'issue.link';
  return 'note.meta.set';
}

const reNumber = /^-?(?:0|[1-9]\d{0,14})(?:[.,]\d{1,15})?$/;

/** PropCoerce: the inline text of a key with no type yet (§9), typed as
 *  inference reads it (§2.5): `true` / `false` a bool, a number (`,` read
 *  as `.`) a number, anything else the trimmed text. */
export function propCoerce(s: string): string | number | boolean {
  const t = s.trim();
  if (t === 'true' || t === 'false') return t === 'true';
  return reNumber.test(t) ? Number(t.replace(',', '.')) : t;
}

const KNOWN: Record<string, Omit<PropDesc, 'source'>> = {
  tags: { type: 'tags' },
  aliases: { type: 'list' },
  cssclasses: { type: 'list' },
  remind: { type: 'datetime' },
  recurrence: { type: 'text' },
};
const KNOWN_DATES = new Set(['due', 'start', 'end', 'scheduled', 'date', 'target']);

const reISODate = /^(\d{4})-(\d{2})-(\d{2})$/;
const reISODT = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{1,2}:\d{2})(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
const rePerson = /^@[A-Za-z0-9_.-]+$/;

const p2 = (n: number): string => String(n).padStart(2, '0');

export function validDate(s: string): boolean {
  const m = reISODate.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

function normTime(s: string): string | null {
  const i = s.indexOf(':');
  if (i < 1 || i > 2 || s.length - i !== 3) return null;
  const h = Number(s.slice(0, i));
  const m = Number(s.slice(i + 1));
  if (!/^\d+$/.test(s.slice(0, i)) || !/^\d+$/.test(s.slice(i + 1)) || h > 23 || m > 59) return null;
  return `${p2(h)}:${p2(m)}`;
}

/** An ISO date or datetime → [date, HH:MM]; ['', ''] when it is neither. */
export function isoDateTime(s: string): [string, string] {
  const m = reISODT.exec(s);
  if (!m || !validDate(m[1])) return ['', ''];
  if (!m[2]) return [m[1], ''];
  const hm = normTime(m[2]);
  return hm ? [m[1], hm] : ['', ''];
}

/** PropResolve: built-in issue field > schema > known key > inference > text. */
export function propResolve(key: string, v: unknown, c: PropCtx = {}): PropDesc {
  if (HIDDEN_PROP_KEYS.has(key) || key.toLowerCase().startsWith('lumi-')) return { type: 'hidden', source: 'builtin' };
  const ro = !META_KEYS.has(key) && !userPropKey(key);
  const mark = (d: PropDesc): PropDesc => (ro || d.type === 'raw' ? { ...d, readonly: true } : d);
  if (c.issue && ISSUE[key]) return mark({ ...ISSUE[key], source: 'builtin' });
  const sd = schemaDesc(c.schema, key);
  if (sd) return mark({ ...sd, source: 'schema' });
  if (KNOWN[key]) return mark({ ...KNOWN[key], source: 'known' });
  if (KNOWN_DATES.has(key)) {
    const dt = typeof v === 'string' && isoDateTime(v.trim())[1] !== '';
    return mark({ type: dt ? 'datetime' : 'date', source: 'known' });
  }
  return mark(propInfer(v, c.notes ?? []));
}

function schemaDesc(schema: Record<string, unknown> | null | undefined, key: string): Omit<PropDesc, 'source'> | null {
  if (!schema || !Object.prototype.hasOwnProperty.call(schema, key)) return null;
  const raw = schema[key];
  const d: Omit<PropDesc, 'source'> = { type: 'text' };
  if (typeof raw === 'string') d.type = raw as PropType;
  else if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const x = raw as Record<string, unknown>;
    d.type = (typeof x.type === 'string' ? x.type : '') as PropType;
    if (typeof x.multi === 'boolean' && (d.type === 'person' || d.type === 'note') && x.multi) d.multi = true;
    if (Array.isArray(x.options) && (d.type === 'select' || d.type === 'multiselect' || d.type === 'list')) {
      const opts = x.options.map(scalarString).filter((s): s is string => !!s);
      if (opts.length) d.options = opts;
    }
  } else return null;
  return PROP_TYPES.includes(d.type) ? d : null;
}

/** The value as text when it is a scalar; null otherwise. */
export function scalarString(v: unknown): string | null {
  if (typeof v === 'string') return v;
  if (typeof v === 'boolean') return String(v);
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return null;
}

/** Types a value with no schema entry. */
export function propInfer(v: unknown, notes: readonly string[]): PropDesc {
  if (v == null) return { type: 'text', source: 'default' };
  if (typeof v === 'boolean') return { type: 'checkbox', source: 'inferred' };
  if (typeof v === 'number') return { type: 'number', source: 'inferred' };
  if (typeof v === 'string') {
    const t = inferString(v, notes);
    return { type: t, source: t === 'text' ? 'default' : 'inferred' };
  }
  if (Array.isArray(v)) {
    if (v.some((x) => scalarString(x) == null)) return { type: 'raw', source: 'inferred' };
    if (!v.length) return { type: 'list', source: 'inferred' };
    const all = (f: (s: string) => boolean) => v.every((x) => typeof x === 'string' && f(x));
    if (all((s) => rePerson.test(s.trim()))) return { type: 'person', multi: true, source: 'inferred' };
    if (all((s) => refLike(s.trim()) && noteRef(s, notes) != null)) return { type: 'note', multi: true, source: 'inferred' };
    return { type: 'list', source: 'inferred' };
  }
  return { type: 'raw', source: 'inferred' };
}

function inferString(s: string, notes: readonly string[]): PropType {
  const t = s.trim();
  if (!t) return 'text';
  if (validDate(t)) return 'date';
  const [d, hm] = isoDateTime(t);
  if (d && hm) return 'datetime';
  if (rePerson.test(t)) return 'person';
  if (refLike(t) && noteRef(t, notes) != null) return 'note';
  return 'text';
}

/** Inference reads a value as a note only when it is written like one (a
 *  path, a `.md` name, a markdown link, a wikilink); a bare word stays text. */
function refLike(s: string): boolean {
  return s.includes('/') || /\.md$/i.test(s) || reRefMD.test(s) || reRefWiki.test(s);
}

const reRefMD = /^\[[^\]]*\]\((?:<([^>]+)>|([^)\s]+))\)$/;
const reRefWiki = /^\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]$/;

/** NoteRef: a value read as a note reference → the note's book-relative
 *  path, or null. Paths (with or without `.md`), markdown links and
 *  (read only) Obsidian wikilinks; a bare name resolves by its unique stem. */
export function noteRef(v: string, notes: readonly string[]): string | null {
  let s = v.trim();
  let bare = true;
  const md = reRefMD.exec(s);
  if (md) {
    s = (md[1] ?? '') + (md[2] ?? '');
    try {
      s = decodeURIComponent(s);
    } catch {
      /* keep it */
    }
    bare = false;
  } else {
    const wk = reRefWiki.exec(s);
    if (wk) s = wk[1].trim();
  }
  s = s.replace(/^\.\//, '').replace(/^\//, '');
  if (!s) return null;
  const has = new Set(notes);
  if (has.has(s)) return s;
  if (!s.toLowerCase().endsWith('.md') && has.has(s + '.md')) return s + '.md';
  if (!bare || s.includes('/')) return null;
  const stem = s.replace(/\.md$/i, '').toLowerCase();
  let found: string | null = null;
  for (const n of notes) {
    const base = n.slice(n.lastIndexOf('/') + 1).replace(/\.md$/i, '').toLowerCase();
    if (base === stem) {
      if (found) return null;
      found = n;
    }
  }
  return found;
}

// ---- date input --------------------------------------------------------------

const WEEKDAY: Record<string, number> = {
  dom: 0, domingo: 0, sun: 0, sunday: 0,
  seg: 1, segunda: 1, 'segunda-feira': 1, mon: 1, monday: 1,
  ter: 2, 'terça': 2, terca: 2, 'terça-feira': 2, 'terca-feira': 2, tue: 2, tues: 2, tuesday: 2,
  qua: 3, quarta: 3, 'quarta-feira': 3, wed: 3, wednesday: 3,
  qui: 4, quinta: 4, 'quinta-feira': 4, thu: 4, thur: 4, thurs: 4, thursday: 4,
  sex: 5, sexta: 5, 'sexta-feira': 5, fri: 5, friday: 5,
  'sáb': 6, sab: 6, 'sábado': 6, sabado: 6, sat: 6, saturday: 6,
};
const reRel = /^([+-])(\d{1,3})(d|w|s|sem)?$/;
const reDM = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?$/;
const reTime = /^(.*?)\s*(?:^|\s|às\s|as\s|at\s)(\d{1,2}:\d{2})$/;

function addDays(d: string, n: number): string {
  const t = new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10) + n));
  return `${t.getUTCFullYear()}-${p2(t.getUTCMonth() + 1)}-${p2(t.getUTCDate())}`;
}

/** ParseDateInput (SPEC-PROPRIEDADES §8): what a person types in a date
 *  or datetime property → `YYYY-MM-DD` / `YYYY-MM-DDTHH:MM`, or null. */
export function parseDateInput(input: string, today: string, withTime = false): string | null {
  let s = input.split(/\s+/).filter(Boolean).join(' ').toLowerCase();
  if (!s || !validDate(today)) return null;
  const [d0, hm0] = isoDateTime(input.trim());
  if (d0) {
    if (!hm0) return d0;
    return withTime ? `${d0}T${hm0}` : null;
  }
  let hm = '';
  const mt = reTime.exec(s);
  if (mt) {
    const t = normTime(mt[2]);
    if (!t) return null;
    hm = t;
    s = mt[1].trim().replace(/ (às|as|at)$/, '').trim();
    if (!s) s = 'hoje';
  }
  if (hm && !withTime) return null;
  const d = dateWord(s, today);
  if (!d) return null;
  return hm ? `${d}T${hm}` : d;
}

function dateWord(s: string, today: string): string | null {
  switch (s) {
    case 'hoje':
    case 'today':
    case 'hj':
      return today;
    case 'amanhã':
    case 'amanha':
    case 'tomorrow':
      return addDays(today, 1);
    case 'ontem':
    case 'yesterday':
      return addDays(today, -1);
  }
  if (Object.prototype.hasOwnProperty.call(WEEKDAY, s)) {
    const wd = new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10))).getUTCDay();
    const n = (WEEKDAY[s] - wd + 7) % 7 || 7;
    return addDays(today, n);
  }
  const r = reRel.exec(s);
  if (r) {
    let n = Number(r[2]);
    if (r[3] === 'w' || r[3] === 's' || r[3] === 'sem') n *= 7;
    return addDays(today, r[1] === '-' ? -n : n);
  }
  const m = reDM.exec(s);
  if (m) {
    let y = +today.slice(0, 4);
    if (m[3]) y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    const v = `${y}-${p2(+m[2])}-${p2(+m[1])}`;
    return v.length === 10 && validDate(v) ? v : null;
  }
  return null;
}

// ---- writes ------------------------------------------------------------------

/** The value an editor writes for a type (SPEC-PROPRIEDADES §4); null unsets. */
export function propWriteValue(d: PropDesc, v: unknown, builtin = false): unknown {
  if (v == null || v === '' || (Array.isArray(v) && !v.length && d.type !== 'list' && d.type !== 'tags' && d.type !== 'multiselect')) return null;
  switch (d.type) {
    case 'checkbox':
      return v === true || v === 'true';
    case 'number': {
      const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'));
      return Number.isFinite(n) ? n : null;
    }
    case 'tags':
      return (Array.isArray(v) ? v : [v]).map((x) => String(x).replace(/^#/, '').trim()).filter(Boolean);
    case 'list':
    case 'multiselect':
      return (Array.isArray(v) ? v : [v]).map((x) => String(x).trim()).filter(Boolean);
    case 'person': {
      const one = (x: unknown) => {
        const u = String(x).trim().replace(/^@/, '');
        return builtin ? u : '@' + u;
      };
      return d.multi ? (Array.isArray(v) ? v : [v]).map(one) : one(Array.isArray(v) ? v[0] : v);
    }
    default:
      return Array.isArray(v) && !d.multi ? v[0] : v;
  }
}

/** A value as a list of strings (chips). */
export function asList(v: unknown): string[] {
  if (v == null || v === '') return [];
  if (Array.isArray(v)) return v.map((x) => scalarString(x) ?? '').filter(Boolean);
  const s = scalarString(v);
  return s ? [s] : [];
}

/** The book's values for one key across notes (most used first), for
 *  list/select suggestions. */
export function valuesUsed(key: string, metas: Iterable<Record<string, unknown> | null | undefined>): string[] {
  const n = new Map<string, number>();
  for (const m of metas) for (const s of asList(m?.[key])) n.set(s, (n.get(s) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([s]) => s);
}
