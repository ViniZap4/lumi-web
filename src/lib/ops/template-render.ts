// The shared template renderer and folder rules (docs/SPEC-TEMPLATES.md
// §2, §3), port of lumi-spec go/ops/templates.go: `template.render`
// (moment-style formats with pt-BR names, one pass, {{cursor}}), rule
// file names, rule matching, template lookup and the settings
// normaliser. Pure and small: the palette and the settings panel import
// it for previews without pulling the multi-note planners. Planners
// never read a clock; the date and time come from the caller.

import { ErrInvalidArgs, errf, pad2, parseISODate, trimSpace, fields } from './core.ts';

/** The templates folder of a book that never chose one. */
export const DEFAULT_TEMPLATES_FOLDER = 'Modelos';

/** At most this many rules (book setting `rules`). */
export const MAX_FOLDER_RULES = 50;

/** One entry of the book setting `rules`. */
export interface FolderRule {
  folder: string;
  template?: string;
  name?: string;
  kind?: string;
  promote_target?: boolean;
}

/** The values a template is rendered with (Go TemplateVars). */
export interface TemplateVars {
  title?: string;
  /** The render date (YYYY-MM-DD). */
  date?: string;
  /** The clock (HH:MM[:SS]); "" = no clock. */
  time?: string;
  /** Format of a bare {{date}} ("" = YYYY-MM-DD). */
  date_format?: string;
  /** "" = unknown: {{book}} is left as written. */
  book?: string;
  folder?: string;
  source?: string;
  task?: string;
  /** A new issue's KEY-n and its project's title (issue.create,
   *  card.promote into a project); absent = {{key}}/{{project}} left as written. */
  key?: string;
  project?: string;
  /** Escape values for the inside of a JSON string (.canvas templates). */
  json?: boolean;
}

// ---- moment-style formats -------------------------------------------------------

const reMomentTok = /\[[^\]]*\]|YYYY|YY|MMMM|MMM|MM|M|DD|D|dddd|ddd|HH|H|mm|ss/g;
const ptMonths = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const ptMonthsS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const ptDays = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const ptDaysS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

function atoiStrict(s: string): number | null {
  // Go strconv.Atoi: optional sign, decimal digits
  if (!/^[+-]?\d+$/.test(s)) return null;
  return Number(s);
}

/** Renders a date (YYYY-MM-DD) and an optional clock (HH:MM[:SS], "" =
 *  none) with the moment subset. null when the date is invalid or the
 *  format needs a time and there is no clock. */
export function formatMoment(date: string, clock: string, format: string): string | null {
  const t = parseISODate(date);
  if (t == null) return null;
  const d = new Date(t);
  let h = 0;
  let mi = 0;
  let s = 0;
  let hasClock = false;
  if (clock !== '') {
    const parts = clock.split(':');
    if (parts.length < 2 || parts.length > 3) return null;
    const hh = atoiStrict(parts[0]);
    const mm = atoiStrict(parts[1]);
    if (hh == null || hh > 23 || hh < 0 || mm == null || mm > 59 || mm < 0) return null;
    h = hh;
    mi = mm;
    if (parts.length === 3) {
      const ss = atoiStrict(parts[2]);
      if (ss == null || ss > 59 || ss < 0) return null;
      s = ss;
    }
    hasClock = true;
  }
  let ok = true;
  const y = d.getUTCFullYear();
  const mo = d.getUTCMonth();
  const day = d.getUTCDate();
  const wd = d.getUTCDay();
  const out = format.replace(reMomentTok, (tok) => {
    switch (tok) {
      case 'YYYY':
        return String(y);
      case 'YY':
        return pad2(y % 100);
      case 'MMMM':
        return ptMonths[mo];
      case 'MMM':
        return ptMonthsS[mo];
      case 'MM':
        return pad2(mo + 1);
      case 'M':
        return String(mo + 1);
      case 'DD':
        return pad2(day);
      case 'D':
        return String(day);
      case 'dddd':
        return ptDays[wd];
      case 'ddd':
        return ptDaysS[wd];
      case 'HH':
      case 'H':
      case 'mm':
      case 'ss':
        if (!hasClock) {
          ok = false;
          return tok;
        }
        if (tok === 'HH') return pad2(h);
        if (tok === 'H') return String(h);
        if (tok === 'mm') return pad2(mi);
        return pad2(s);
    }
    return tok.slice(1, -1);
  });
  return ok ? out : null;
}

const reCtxNow = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/;

/** ctx.now's wall-clock time as HH:MM:SS, or "" without a clock. */
export function clockOf(now: string): string {
  const m = reCtxNow.exec(now);
  if (!m) return '';
  const h = Number(m[2]);
  const mi = Number(m[3]);
  const s = m[4] ? Number(m[4]) : 0;
  if (h > 23 || mi > 59 || s > 59) return '';
  return m[2] + ':' + m[3] + ':' + pad2(s);
}

/** ctx.now's date when it holds a valid one, else "". */
export function dateOfNow(now: string): string {
  const m = reCtxNow.exec(now);
  return m && parseISODate(m[1]) != null ? m[1] : '';
}

/** The local wall clock as ctx.now (`YYYY-MM-DDTHH:MM:SS`), for live
 *  clients that plan or preview with their own clock. */
export function localNow(d = new Date()): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

/** The template variables of a new issue (issue.create and card.promote
 *  into a project, SPEC-PROJECTS §3): {{key}} the KEY-n, {{project}} the
 *  project's title. */
export function issueVars(v: TemplateVars, key: string, project: string): TemplateVars {
  return { ...v, key, project };
}

// ---- the renderer -------------------------------------------------------------

const reTplVar = /\{\{([a-z]+)(:[^{}\r\n]*)?\}\}/g;

/** Renders a template (SPEC-TEMPLATES §2) in one pass; every {{cursor}}
 *  is removed, `cursor` is the UTF-16 offset of the first one in the
 *  output, or -1. */
export function renderTemplate(tpl: string, v: TemplateVars): { text: string; cursor: number } {
  let out = '';
  let cursor = -1;
  let last = 0;
  reTplVar.lastIndex = 0;
  for (const m of tpl.matchAll(reTplVar)) {
    const start = m.index!;
    const end = start + m[0].length;
    const name = m[1];
    const hasFmt = m[2] !== undefined;
    let f = hasFmt ? m[2].slice(1) : '';
    let val = '';
    let ok = true;
    switch (name) {
      case 'title':
      case 'book':
      case 'folder':
      case 'source':
      case 'task':
      case 'key':
      case 'project':
        if (hasFmt) {
          ok = false;
          break;
        }
        if (name === 'title') val = v.title ?? '';
        else if (name === 'book') {
          val = v.book ?? '';
          ok = val !== '';
        } else if (name === 'key' || name === 'project') {
          val = v[name] ?? '';
          ok = val !== '';
        } else if (name === 'folder') val = v.folder ?? '';
        else if (name === 'source') val = v.source ?? '';
        else val = v.task ?? '';
        if (ok && v.json) val = JSON.stringify(val).slice(1, -1);
        break;
      case 'date': {
        if (f === '') f = v.date_format || 'YYYY-MM-DD';
        const r = formatMoment(v.date ?? '', v.time ?? '', f);
        if (r == null) ok = false;
        else val = r;
        break;
      }
      case 'time': {
        if (f === '') f = 'HH:mm';
        if (!v.time) {
          ok = false;
          break;
        }
        const r = formatMoment(v.date ?? '', v.time, f);
        if (r == null) ok = false;
        else val = r;
        break;
      }
      case 'cursor':
        if (hasFmt) {
          ok = false;
          break;
        }
        out += tpl.slice(last, start);
        if (cursor < 0) cursor = out.length;
        last = end;
        continue;
      default:
        ok = false;
    }
    if (!ok) continue; // left as written
    out += tpl.slice(last, start) + val;
    last = end;
  }
  out += tpl.slice(last);
  return { text: out, cursor };
}

/** Makes a rendered name safe as a file name (Go SanitizeFileName). */
export function sanitizeFileName(s: string): string {
  let sb = '';
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (ch === '/' || ch === '\\' || ch === ':') sb += '-';
    else if ('*?"<>|[]#^'.includes(ch) || c < 0x20 || c === 0x7f) continue;
    else if ((/\s/u.test(ch) && c !== 0xfeff) || c === 0x85) sb += ' ';
    else sb += ch;
  }
  let out = fields(sb).join(' ');
  out = out.replace(/^[. ]+/, '');
  const runes = Array.from(out);
  if (runes.length > 120) out = runes.slice(0, 120).join('');
  return out.replace(/[ .]+$/, '');
}

/** A rule's `name` pattern rendered for a note titled v.title; an empty
 *  result falls back to the sanitised title. */
export function ruleFileName(pattern: string, v: TemplateVars): string {
  const { text } = renderTemplate(pattern, { ...v, json: false });
  const n = sanitizeFileName(text);
  return n !== '' ? n : sanitizeFileName(v.title ?? '');
}

// ---- folder rules ------------------------------------------------------------

export function ruleFolder(f: string): string {
  return trimSpace(f).replace(/^\/+|\/+$/g, '');
}

const canon = (s: string) => s.normalize('NFC');

/** The index of the rule for notes created in folder dir ("" = root):
 *  the longest whole-segment folder prefix, the first on a tie; -1 when
 *  none. Notes inside the templates folder match no rule. */
export function matchRule(rules: readonly FolderRule[], dir: string, templatesFolder: string): number {
  dir = canon(dir.replace(/^\/+|\/+$/g, ''));
  if (dir === '.') dir = '';
  const tf = canon(templatesFolder.replace(/^\/+|\/+$/g, ''));
  if (tf !== '' && (dir === tf || dir.startsWith(tf + '/'))) return -1;
  let best = -1;
  let bestLen = -1;
  rules.forEach((r, i) => {
    const f = canon(ruleFolder(r.folder ?? ''));
    if (f === '' || dir === f || dir.startsWith(f + '/')) {
      if (f.length > bestLen) {
        best = i;
        bestLen = f.length;
      }
    }
  });
  return best;
}

/** The index of the rule marked promote_target, or -1. */
export function promoteRule(rules: readonly FolderRule[]): number {
  return rules.findIndex((r) => !!r.promote_target);
}

function utf8Bytes(s: string): number {
  return new TextEncoder().encode(s).length;
}

/** A safe book-relative folder or file path ("" = root is valid). */
export function validBookFolder(p: string): boolean {
  p = p.replace(/^\/+|\/+$/g, '');
  if (p === '') return true;
  if (utf8Bytes(p) > 256 || /[\\\x00\r\n]/.test(p)) return false;
  for (const seg of p.split('/')) {
    if (seg === '' || seg === '.' || seg === '..' || seg.startsWith('.')) return false;
  }
  return true;
}

/** A refused templates folder or rule (rule -1 = the folder or the list). */
export class TemplateSettingsError extends Error {
  readonly rule: number;
  constructor(rule: number, message: string) {
    super(message);
    this.rule = rule;
  }
}

/** Validates and normalises `templates.folder` and `rules` (Go
 *  NormalizeTemplateSettings). Throws TemplateSettingsError. */
export function normalizeTemplateSettings(folder: string, rules: readonly FolderRule[]): { folder: string; rules: FolderRule[] } {
  folder = ruleFolder(folder);
  if (folder !== '' && !validBookFolder(folder)) throw new TemplateSettingsError(-1, 'invalid templates folder');
  if (rules.length > MAX_FOLDER_RULES) throw new TemplateSettingsError(-1, 'at most 50 folder rules');
  const out: FolderRule[] = [];
  const seen = new Set<string>();
  let promote = false;
  rules.forEach((r0, i) => {
    const bad = (msg: string) => new TemplateSettingsError(i, `rule ${i + 1}: ${msg}`);
    const r: FolderRule = { folder: ruleFolder(r0.folder ?? '') };
    if (!validBookFolder(r.folder)) throw bad('invalid folder');
    const k = canon(r.folder);
    if (seen.has(k)) throw bad('duplicate folder');
    seen.add(k);
    let tpl = trimSpace(r0.template ?? '');
    let tkind = '';
    if (tpl !== '') {
      tpl = tpl.replace(/^\//, '');
      const low = tpl.toLowerCase();
      if (low.endsWith('.canvas')) tkind = 'canvas';
      else if (!low.endsWith('.md')) tpl += '.md';
      if (!validBookFolder(tpl) || utf8Bytes(tpl) > 512) throw bad('invalid template path');
      r.template = tpl;
    }
    const name = trimSpace(r0.name ?? '');
    if (utf8Bytes(name) > 200 || /[\r\n\x00]/.test(name)) throw bad('invalid name pattern');
    if (name !== '') r.name = name;
    const kind = trimSpace(r0.kind ?? '');
    switch (kind) {
      case '':
      case 'note':
      case 'board':
        if (tkind === 'canvas' && kind !== '') throw bad('a .canvas template makes canvases');
        break;
      case 'canvas':
        if (tpl !== '' && tkind !== 'canvas') throw bad('a canvas rule needs a .canvas template');
        break;
      default:
        throw bad('kind is note, board or canvas');
    }
    if (kind !== '') r.kind = kind;
    if (r0.promote_target) {
      if (promote) throw bad('only one folder can be the promote target');
      promote = true;
      r.promote_target = true;
    }
    out.push(r);
  });
  return { folder, rules: out };
}

// ---- template lookup ---------------------------------------------------------

const reBadPath = /(^|\/)\.\.?(\/|$)|^\/|\\/;

/** The book paths a `template` argument may name, in lookup order
 *  (throws invalid_args for a refused argument). */
export function templateCandidates(arg: string, templatesFolder: string): string[] {
  arg = trimSpace(arg);
  if (arg === '' || reBadPath.test(arg) || arg.includes('\x00')) throw errf(ErrInvalidArgs, `invalid template "${arg}"`);
  const withExt = (p: string) => {
    const low = p.toLowerCase();
    if (low.endsWith('.md') || low.endsWith('.canvas')) return [p];
    return [p + '.md', p + '.canvas'];
  };
  if (arg.includes('/')) return withExt(arg);
  return [...withExt(templatesFolder + '/' + arg), ...withExt(arg)];
}

/** The templates folder of a settings value (trimmed; default Modelos). */
export function templatesFolderOf(folder: string | null | undefined): string {
  const f = trimSpace(folder ?? '').replace(/^\/+|\/+$/g, '');
  return f !== '' ? f : DEFAULT_TEMPLATES_FOLDER;
}
