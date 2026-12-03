// Template ops (docs/SPEC-TEMPLATES.md §4), port of lumi-spec
// go/ops/templates.go (the create path) and templates_ops.go: note.create
// with templates, kinds and folder rules; template.insert; template.list;
// task.promote. card.promote (multi.ts) and daily.open (dates-ops.ts) use
// the same create path. Every helper here is a function declaration:
// multi.ts and this module import each other.

import {
  ErrConflict,
  ErrInvalidArgs,
  ErrNotFound,
  ErrWrongKind,
  argBoolPtr,
  argStr,
  argsObj,
  errf,
  eolOf,
  fields,
  goSort,
  isRecord,
  oneLine,
  splitLinesK,
  trimSpace,
  utf8Len,
  type PlanCtx,
} from './core.ts';
import { apply, diffRange, type Edit } from './edits.ts';
import { isKanbanText } from './kanban.ts';
import { currentMeta, findFrontmatter, planMetaInline, readFrontmatter, renderMetaKey, validateMetaPatch } from './meta.ts';
import { parseTokens } from './tokens.ts';
import { datesOf, parseDateTokens, type Dates } from './dates.ts';
import { agendaNoteTitle, agendaTitle } from './dates-ops.ts';
import { decodeLineAddr, indentWidth, isTask, lineAddrOf, lineID, resolveLine, scanMarkdown, sectionInsert, subtreeEnd } from './markdown-ops.ts';
import { LinkIndex, LinkStyleWiki, linkFiles, linkStem, markdownLink } from './links.ts';
import { EMPTY_CANVAS } from './canvas.ts';
import { boardBody, cleanPath, createStep, exists, noteCtx, noteMeta, noteOf, pathBase, pathDir, pathJoin, promoteLink, type MultiPlanner } from './multi.ts';
import type { MultiIn, NoteIn, Plan, RawStep } from './plan.ts';
import {
  clockOf,
  matchRule,
  promoteRule,
  renderTemplate,
  ruleFileName,
  ruleFolder,
  templateCandidates,
  validBookFolder,
  type FolderRule,
  type TemplateVars,
} from './template-render.ts';

type Inp = Required<MultiIn>;

export function normEOL(s: string): string {
  return s.replace(/\r\n|\r/g, '\n');
}

export function dirOfPath(p: string): string {
  const d = pathDir(p);
  return d === '.' || d === '/' ? '' : d;
}

function extKind(kind: string): string {
  return kind === 'canvas' ? '.canvas' : '.md';
}

function argKind(k: string): string {
  switch (k) {
    case '':
      return '';
    case 'note':
    case 'markdown':
      return 'markdown';
    case 'board':
    case 'canvas':
      return k;
  }
  throw errf(ErrInvalidArgs, 'kind is note, board or canvas');
}

/** The rule for notes created in dir (folder normalised), or null. */
export function ctxRule(ctx: PlanCtx, dir: string): FolderRule | null {
  const i = matchRule(ctx.rules, dir, ctx.templatesFolder());
  if (i < 0) return null;
  return { ...ctx.rules[i], folder: ruleFolder(ctx.rules[i].folder ?? '') };
}

export function templateVars(ctx: PlanCtx, title: string, folder: string): TemplateVars {
  return { title, date: ctx.today(), time: clockOf(ctx.now), book: ctx.book, folder };
}

export function resolveTemplateFor(inp: Inp, arg: string, ctx: PlanCtx): { path: string; note: NoteIn } {
  for (const p of templateCandidates(arg, ctx.templatesFolder())) {
    if (Object.prototype.hasOwnProperty.call(inp.notes, p)) return { path: p, note: inp.notes[p] };
  }
  throw errf(ErrNotFound, `template "${arg}" not found`, { template: arg });
}

/** A template note split into its body, its cleaned frontmatter and its
 *  kind (Go templateParts). */
export function templateParts(p: string, n: NoteIn, ctx: PlanCtx): { body: string; meta: Record<string, unknown> | null; kind: string } {
  let kind = n.kind ?? '';
  if (p.toLowerCase().endsWith('.canvas')) return { body: n.text, meta: null, kind: 'canvas' };
  let body: string;
  let raw: Record<string, unknown> | null = null;
  if (ctx.inline()) {
    body = n.text;
    const b = findFrontmatter(n.text);
    if (b.ok) {
      raw = readFrontmatter(n.text);
      body = n.text.slice(b.end);
    }
    if (kind === '' && isKanbanText(n.text)) kind = 'board';
  } else {
    body = n.text;
    raw = n.meta ?? null;
    if (kind === '' && raw?.['kanban-plugin'] != null) kind = 'board';
  }
  if (kind === '') kind = 'markdown';
  let meta: Record<string, unknown> | null = null;
  for (const [k, v] of Object.entries(raw ?? {})) {
    if (k === 'id' || k === 'created_at' || k === 'updated_at') continue;
    if (k === 'title' && !(typeof v === 'string' && v.includes('{{'))) continue;
    meta ??= {};
    meta[k] = v;
  }
  return { body, meta, kind };
}

/** Renders the placeholders of every string value; values lumi cannot
 *  write back are dropped. */
export function renderMeta(meta: Record<string, unknown> | null, v: TemplateVars): Record<string, unknown> {
  const vv = { ...v, json: false };
  const r = (s: string) => renderTemplate(s, vv).text;
  const out: Record<string, unknown> = {};
  for (const [k, val0] of Object.entries(meta ?? {})) {
    let val = val0;
    if (typeof val === 'string') val = r(val);
    else if (Array.isArray(val)) val = val.map((it) => (typeof it === 'string' ? r(it) : it));
    else if (isRecord(val)) {
      const c: Record<string, unknown> = {};
      for (const [mk, it] of Object.entries(val)) c[mk] = typeof it === 'string' ? r(it) : it;
      val = c;
    }
    if (renderMetaKey(k, val, '\n') != null) out[k] = val;
  }
  return out;
}

function asList(v: unknown): unknown[] {
  if (Array.isArray(v)) return v;
  if (v == null) return [];
  return [v];
}

function unionList(a: unknown, b: unknown): unknown[] {
  const out: unknown[] = [];
  const seen = new Set<unknown>();
  for (const v of [...asList(a), ...asList(b)]) {
    if (!seen.has(v)) {
      seen.add(v);
      out.push(v);
    }
  }
  return out;
}

/** The template's frontmatter overridden by the op's own keys; `tags`
 *  are the union (template first). */
export function mergeMeta(tpl: Record<string, unknown> | null, own: Record<string, unknown> | null): Record<string, unknown> | null {
  const tl = tpl ? Object.keys(tpl).length : 0;
  const ol = own ? Object.keys(own).length : 0;
  if (tl === 0 && ol === 0) return null;
  const out: Record<string, unknown> = { ...(tpl ?? {}) };
  for (const [k, v] of Object.entries(own ?? {})) {
    if (k === 'tags' && Object.prototype.hasOwnProperty.call(out, 'tags')) {
      out.tags = unionList(out.tags, v);
      continue;
    }
    out[k] = v;
  }
  return out;
}

function checkTemplateMeta(m: Record<string, unknown> | null): void {
  if (!m) return;
  const keys = Object.keys(m);
  if (keys.length > 64) throw errf(ErrInvalidArgs, 'the frontmatter has more than 64 keys');
  let size = 0;
  for (const k of keys) size += utf8Len(renderMetaKey(k, m[k], '\n') ?? '');
  if (size > 8192) throw errf(ErrInvalidArgs, 'the frontmatter exceeds 8 KB');
}

// ---- creating a note from a template -------------------------------------------

export interface TplCreate {
  path: string;
  kind: string;
  tplPath: string;
  tpl: NoteIn | null;
  vars: TemplateVars;
  extra: string;
  fallback: string;
  own: Record<string, unknown> | null;
  needBoard: boolean;
}

export function tplCreate(c: Partial<TplCreate> & { path: string; kind: string; vars: TemplateVars }): TplCreate {
  return { tplPath: '', tpl: null, extra: '', fallback: '', own: null, needBoard: false, ...c };
}

/** The create step and the caret ({{cursor}}, UTF-16 in the new note's
 *  text; -1 when none). */
export function buildCreate(c: TplCreate, ctx: PlanCtx): { step: RawStep; cursor: number } {
  let body = c.fallback;
  let cur = -1;
  let meta = c.own;
  if (c.tpl) {
    const tp = templateParts(c.tplPath, c.tpl, ctx);
    const r = renderTemplate(tp.body, { ...c.vars, json: c.kind === 'canvas' });
    body = r.text;
    cur = r.cursor;
    meta = mergeMeta(renderMeta(tp.meta, c.vars), c.own);
  }
  if (c.extra !== '') {
    if (trimSpace(body) === '') body = c.extra;
    else {
      const trimmed = body.replace(/[\r\n]+$/, '');
      if (cur > trimmed.length) cur = trimmed.length;
      body = trimmed + '\n\n' + c.extra;
    }
  }
  if (c.kind === 'canvas') meta = null;
  else if (c.needBoard && meta?.['kanban-plugin'] == null && !isKanbanText(body)) meta = { 'kanban-plugin': 'board', ...(meta ?? {}) };
  checkTemplateMeta(meta);
  const st = createStep(c.path, c.kind, body, meta, ctx);
  if (cur >= 0) {
    const full = st.edits.length ? st.edits[0].insert : body;
    cur = full.length - body.length + cur;
  }
  return { step: st, cursor: cur };
}

// ---- note.create ---------------------------------------------------------------

export const planNoteCreate: MultiPlanner = (inp, raw, ctx) => {
  const a = argsObj(raw, ['path', 'text', 'meta', 'template', 'kind', 'rules']);
  const pathArg = argStr(a, 'path');
  const textArg = argStr(a, 'text');
  const tplArg = argStr(a, 'template');
  const kindArg = argStr(a, 'kind');
  const rulesArg = argBoolPtr(a, 'rules');
  const meta = a.meta == null ? null : (a.meta as Record<string, unknown>);
  if (meta != null && !isRecord(meta)) throw errf(ErrInvalidArgs, 'args: meta must be an object');
  let kind = argKind(kindArg);
  const rawPath = trimSpace(pathArg);
  let ext = '';
  let stem = rawPath;
  if (rawPath.toLowerCase().endsWith('.canvas')) {
    ext = '.canvas';
    stem = rawPath.slice(0, -'.canvas'.length);
  } else if (rawPath.endsWith('.md')) {
    ext = '.md';
    stem = rawPath.slice(0, -'.md'.length);
  }
  if (stem === '' || stem.endsWith('/')) throw errf(ErrInvalidArgs, `invalid path "${pathArg}"`);
  cleanPath(stem + '.md', '');
  const dir = dirOfPath(stem);
  const typed = pathBase(stem);

  const rule = rulesArg === undefined || rulesArg ? ctxRule(ctx, dir) : null;
  let ruleApplied = false;
  let ruleKind = '';
  let ruleTpl = '';
  if (rule && tplArg === '' && kind === '') {
    let rk = '';
    try {
      rk = argKind(rule.kind ?? '');
    } catch {
      rk = '';
    }
    if (rk === '' && (rule.template ?? '').toLowerCase().endsWith('.canvas')) rk = 'canvas';
    const eff = rk || 'markdown';
    if (!(ext === '.canvas' && eff !== 'canvas') && !(ext === '.md' && eff === 'canvas')) {
      ruleKind = rk;
      ruleTpl = rule.template ?? '';
    }
  }
  let tpl: NoteIn | null = null;
  let tplPath = '';
  let tplKind = '';
  if (tplArg !== '' || ruleTpl !== '') {
    let arg = tplArg;
    if (arg === '') {
      arg = ruleTpl;
      ruleApplied = true;
    }
    const r = resolveTemplateFor(inp, arg, ctx);
    tpl = r.note;
    tplPath = r.path;
    tplKind = templateParts(r.path, r.note, ctx).kind;
  }
  if (kind !== '') {
    if (tpl && (kind === 'canvas') !== (tplKind === 'canvas')) throw errf(ErrInvalidArgs, `the template ${tplPath} does not make a ${kindArg}`);
  } else if (tpl) kind = tplKind;
  else if (ruleKind !== '') {
    kind = ruleKind;
    ruleApplied = true;
  } else if (ext === '.canvas') throw errf(ErrInvalidArgs, `note.create makes markdown notes; use canvas.create (or kind canvas) for "${pathArg}"`);
  else kind = 'markdown';
  if (ext !== '' && (ext === '.canvas') !== (kind === 'canvas')) throw errf(ErrInvalidArgs, `the extension of "${pathArg}" does not match the kind ${kind}`);
  if (kind === 'canvas' && (textArg !== '' || (meta && Object.keys(meta).length > 0))) throw errf(ErrInvalidArgs, 'a canvas takes no text or meta');
  if (kind === 'board' && textArg !== '') throw errf(ErrInvalidArgs, 'a board takes no text; use card.add');
  if (meta && Object.keys(meta).length) validateMetaPatch({ set: meta });
  const vars = templateVars(ctx, typed, dir);
  let base = typed;
  if (rule && rule.name) {
    base = ruleFileName(rule.name, vars);
    ruleApplied = true;
  }
  const p = cleanPath(pathJoin(dir, base) + extKind(kind), '');
  if (exists(inp, p)) throw errf(ErrConflict, `${p} exists`);
  let text = normEOL(textArg);
  if (text !== '' && !text.endsWith('\n')) text += '\n';
  const c = tplCreate({ path: p, kind, tplPath, tpl, vars, own: meta, needBoard: kind === 'board' });
  if (kind === 'markdown') {
    c.fallback = text;
    if (tpl) c.extra = text;
  } else if (kind === 'board') c.fallback = boardBody(['A fazer', 'Fazendo', 'Feito'], new Set(), ctx);
  else c.fallback = EMPTY_CANVAS;
  const { step, cursor } = buildCreate(c, ctx);
  const res: Record<string, unknown> = { path: p };
  if (kind !== 'markdown') res.kind = kind;
  if (tplPath !== '') res.template = tplPath;
  if (cursor >= 0) res.cursor = cursor;
  if (ruleApplied && rule) res.rule = rule.folder;
  return { steps: [step], result: res };
};

// ---- template.insert -----------------------------------------------------------

/** Go ByteOffset validity for a UTF-16 offset: inside the text and not
 *  between the halves of a surrogate pair. */
function validOffset(text: string, u: number): boolean {
  if (u < 0 || u > text.length) return false;
  if (u > 0 && u < text.length) {
    const hi = text.charCodeAt(u - 1);
    const lo = text.charCodeAt(u);
    if (hi >= 0xd800 && hi <= 0xdbff && lo >= 0xdc00 && lo <= 0xdfff) return false;
  }
  return true;
}

export function planTemplateInsert(text: string, raw: unknown, ctx: PlanCtx): Plan {
  const a = argsObj(raw, ['template', 'at']);
  const tplArg = argStr(a, 'template');
  let atLine: number | undefined;
  let atCursor: number | undefined;
  if (a.at != null) {
    const at = argsObj(a.at, ['line', 'cursor']);
    for (const k of ['line', 'cursor'] as const) {
      const v = at[k];
      if (v == null) continue;
      if (typeof v !== 'number' || !Number.isInteger(v)) throw errf(ErrInvalidArgs, `args: at.${k} must be an integer`);
      if (k === 'line') atLine = v;
      else atCursor = v;
    }
  }
  if (ctx.kind === 'canvas' || ctx.kind === 'board') throw errf(ErrWrongKind, 'templates are inserted into markdown notes');
  const cands = templateCandidates(tplArg, ctx.templatesFolder());
  if (!ctx.template || !cands.includes(ctx.template.path)) throw errf(ErrNotFound, `template "${tplArg}" not found`, { template: tplArg });
  const tn: NoteIn = { text: ctx.template.text, kind: ctx.template.kind, meta: ctx.template.meta ?? null };
  const tp = templateParts(ctx.template.path, tn, ctx);
  if (tp.kind !== 'markdown') throw errf(ErrInvalidArgs, `only markdown templates can be inserted (${ctx.template.path} is a ${tp.kind})`);
  const cur = currentMeta(text, ctx) ?? {};
  let title = typeof cur.title === 'string' ? cur.title : '';
  if (trimSpace(title) === '' && ctx.path !== '') title = linkStem(pathBase(ctx.path));
  const vars = templateVars(ctx, trimSpace(title), dirOfPath(ctx.path));
  const r = renderTemplate(normEOL(tp.body), vars);
  let rendered = r.text;
  let cb = r.cursor;
  const eol = eolOf(text);
  if (eol !== '\n') {
    if (cb >= 0) cb += rendered.slice(0, cb).split('\n').length - 1;
    rendered = rendered.replaceAll('\n', eol);
  }
  let fmEnd = 0;
  if (ctx.inline()) {
    const b = findFrontmatter(text);
    if (b.ok) fmEnd = b.end;
  }
  let at = 0;
  let pre = '';
  let ins = rendered;
  if (atLine !== undefined && atCursor !== undefined) throw errf(ErrInvalidArgs, 'at takes line or cursor, not both');
  if (atCursor !== undefined) {
    if (!validOffset(text, atCursor)) throw errf(ErrInvalidArgs, `cursor ${atCursor} is outside the note`);
    at = Math.max(atCursor, fmEnd);
  } else if (atLine !== undefined) {
    const ls = splitLinesK(text);
    const n = atLine;
    if (n < 1 || n > ls.length + 1) throw errf(ErrInvalidArgs, `line ${n} is outside the note (1..${ls.length + 1})`);
    at = text.length;
    if (n <= ls.length) at = ls[n - 1].start;
    at = Math.max(at, fmEnd);
    if (at === text.length && at > 0 && text[at - 1] !== '\n') pre = eol;
    if (ins !== '' && !ins.endsWith('\n')) ins += eol;
  } else {
    const lead = ins.length - ins.replace(/^[\r\n]+/, '').length;
    ins = ins.slice(lead).replace(/[\r\n]+$/, '');
    if (cb >= 0) cb = Math.min(Math.max(cb - lead, 0), ins.length);
    if (ins !== '') {
      ins += eol;
      const s = sectionInsert(text, scanMarkdown(text), '', false);
      at = s.at;
      pre = s.pre;
    } else at = text.length;
  }
  // frontmatter: keys the note lacks are added; tags are merged
  const set: Record<string, unknown> = {};
  const has = (k: string) => Object.prototype.hasOwnProperty.call(cur, k);
  for (const [k, v] of Object.entries(renderMeta(tp.meta, vars))) {
    if (k === 'tags' && has('tags')) {
      const u = unionList(cur.tags, v);
      if (u.length !== asList(cur.tags).length) set.tags = u;
      continue;
    }
    if (!has(k)) set[k] = v;
  }
  checkTemplateMeta(set);
  const plan: Plan = { edits: [] };
  let metaEdits: Edit[] = [];
  if (Object.keys(set).length) {
    if (ctx.inline()) metaEdits = planMetaInline(text, { set });
    else plan.meta = { set };
  }
  let insStart = 0;
  if (ins !== '') {
    const ie: Edit = { from: at, to: at, insert: pre + ins };
    let shiftBy = 0;
    const keep: Edit[] = [];
    for (const e of metaEdits) {
      if (e.from === at && e.to === at) {
        ie.insert = e.insert + ie.insert;
        shiftBy += e.insert.length;
        continue;
      }
      if (e.from < at) shiftBy += e.insert.length - (e.to - e.from);
      keep.push(e);
    }
    plan.edits = [...keep, ie];
    insStart = at + shiftBy + pre.length;
  } else plan.edits = metaEdits;
  const res: Record<string, unknown> = { template: ctx.template.path };
  if (ins !== '') {
    res.from = insStart;
    res.to = insStart + ins.length;
    if (cb >= 0) res.cursor = insStart + cb;
  }
  plan.result = res;
  return plan;
}

// ---- template.list --------------------------------------------------------------

const MAX_TEMPLATES_LISTED = 200;

export function templatePreview(body: string): string {
  body = normEOL(body).replace(/^\n+/, '');
  const lines = body.split('\n').slice(0, 8);
  let s = lines.join('\n').replace(/[\n \t]+$/, '');
  const runes = Array.from(s);
  if (runes.length > 400) s = runes.slice(0, 400).join('');
  return s;
}

export const planTemplateList: MultiPlanner = (inp, raw, ctx) => {
  const a = argsObj(raw, ['folder']);
  const folderArg = argStr(a, 'folder');
  let folder = ctx.templatesFolder();
  const f = trimSpace(folderArg).replace(/^\/+|\/+$/g, '');
  if (f !== '') {
    if (!validBookFolder(f)) throw errf(ErrInvalidArgs, `invalid folder "${folderArg}"`);
    folder = f;
  }
  const prefix = folder + '/';
  const items: Record<string, unknown>[] = [];
  let truncated = false;
  for (const p of goSort(Object.keys(inp.notes))) {
    if (!p.startsWith(prefix) || !validBookFolder(p)) continue;
    const low = p.toLowerCase();
    let ext = '';
    if (low.endsWith('.md')) ext = '.md';
    else if (low.endsWith('.canvas')) ext = '.canvas';
    else continue;
    if (items.length >= MAX_TEMPLATES_LISTED) {
      truncated = true;
      break;
    }
    const tp = templateParts(p, inp.notes[p], ctx);
    const it: Record<string, unknown> = { path: p, name: p.slice(prefix.length, p.length - ext.length), kind: tp.kind };
    if (tp.kind !== 'canvas') it.preview = templatePreview(tp.body);
    items.push(it);
  }
  const res: Record<string, unknown> = { folder, templates: items };
  if (truncated) res.truncated = true;
  return { steps: [], result: res };
};

// ---- task.promote ---------------------------------------------------------------

/** Every token of a line except the `^id`, in line order, as written. */
export function keptTokens(content: string): string[] {
  const sp: { s: number; e: number }[] = [];
  for (const t of parseDateTokens(content)) sp.push({ s: t.start, e: t.end });
  for (const t of parseTokens(content)) if (t.field !== 'id') sp.push({ s: t.start, e: t.end });
  sp.sort((x, y) => x.s - y.s);
  const out: string[] = [];
  let last = -1;
  for (const x of sp) {
    if (x.s < last) continue;
    out.push(content.slice(x.s, x.e));
    last = x.e;
  }
  return out;
}

const reFileUnsafe = /[\\/:*?"<>|[\]#^]+/g;

/** A file-safe title (card.promote's rule). */
export function promoteTitle(s: string): string {
  s = trimSpace(oneLine(s).replace(reFileUnsafe, ' '));
  s = fields(s).join(' ');
  const r = Array.from(s);
  if (r.length > 80) s = trimSpace(r.slice(0, 80).join(''));
  return s;
}

/** {{source}}: a link from the new note to the promoted item (`#^id`). */
export function sourceLink(inp: Inp, ctx: PlanCtx, from: string, target: string, label: string, id: string): string {
  if (ctx.linkStyle === LinkStyleWiki) {
    const s = new LinkIndex([...linkFiles(inp), from]).wikiLink(from, target, '', '^' + id, true);
    if (s != null) return s;
  }
  return markdownLink(from, target, label, '^' + id, true);
}

/** A promoted item's frontmatter from its tokens. */
export function datesMeta(d: Dates, tags: string[]): Record<string, unknown> {
  const m: Record<string, unknown> = {};
  if (d.due) m.due = d.time ? d.due + 'T' + d.time : d.due;
  if (d.scheduled) m.scheduled = d.scheduled;
  if (d.start) m.start = d.start;
  if (d.remind) m.remind = d.remind.replace(' ', 'T');
  if (d.recurrence) m.recurrence = d.recurrence;
  if (tags.length) m.tags = [...tags];
  return m;
}

/** The template of a promoted note: the argument, else the rule of the
 *  target folder (markdown templates only). */
export function promoteTemplate(inp: Inp, ctx: PlanCtx, arg: string, rule: FolderRule | null): { path: string; note: NoteIn | null } {
  if (arg === '' && rule && rule.template && rule.kind !== 'board' && rule.kind !== 'canvas' && !rule.template.toLowerCase().endsWith('.canvas')) arg = rule.template;
  if (arg === '') return { path: '', note: null };
  const r = resolveTemplateFor(inp, arg, ctx);
  const k = templateParts(r.path, r.note, ctx).kind;
  if (k !== 'markdown') throw errf(ErrInvalidArgs, `a promoted item becomes a markdown note; ${r.path} is a ${k}`);
  return r;
}

function dedent(s: string, w: number): string {
  let col = 0;
  let k = 0;
  while (k < s.length && col < w) {
    if (s[k] === ' ') col++;
    else if (s[k] === '\t') col += 4;
    else return s.slice(k);
    k++;
  }
  return s.slice(k);
}

export const planTaskPromote: MultiPlanner = (inp, raw, ctx) => {
  const a = argsObj(raw, ['note', 'task', 'title', 'folder', 'template']);
  const note = argStr(a, 'note');
  const task = decodeLineAddr(a.task, 'task');
  const titleArg = argStr(a, 'title');
  const folderArg = argStr(a, 'folder');
  const tplArg = argStr(a, 'template');
  const n = noteOf(inp, note);
  const nctx = noteCtx(ctx, note, n);
  if (nctx.kind !== 'markdown') throw errf(ErrWrongKind, `${note} is a ${nctx.kind}; task.promote works on markdown notes (card.promote for cards)`);
  const text = n.text;
  const ls = scanMarkdown(text);
  const i = resolveLine(text, ls, task, isTask, nctx);
  const l = ls[i];
  const content = text.slice(l.contentStart, l.cEnd);
  const at = agendaTitle(content);
  const plain = at.title;
  let title = promoteTitle(titleArg);
  if (title === '') title = promoteTitle(plain);
  if (title === '') throw errf(ErrInvalidArgs, 'the task has no title; pass title');
  let folder = trimSpace(folderArg).replace(/^\/+|\/+$/g, '');
  if (folder === '') {
    const k = promoteRule(ctx.rules);
    folder = k >= 0 ? ruleFolder(ctx.rules[k].folder ?? '') : dirOfPath(note);
  }
  if (folder !== '' && !validBookFolder(folder)) throw errf(ErrInvalidArgs, `invalid folder "${folderArg}"`);
  const rule = ctxRule(ctx, folder);
  const tp = promoteTemplate(inp, ctx, tplArg, rule);
  const vars = templateVars(ctx, title, folder);
  vars.task = plain;
  let base = title;
  if (rule && rule.name) base = ruleFileName(rule.name, vars);
  const np = cleanPath(pathJoin(folder, base), '.md');
  if (exists(inp, np)) throw errf(ErrConflict, `${np} exists`);
  let id = lineID(l.s);
  if (id === '') id = ctx.nextBlockID();
  vars.source = sourceLink(inp, ctx, np, note, agendaNoteTitle(note, noteMeta(n, nctx)), id);

  // nested lines move into the note, dedented
  let end = subtreeEnd(ls, i);
  while (end > i + 1 && trimSpace(ls[end - 1].s) === '') end--;
  let nested = '';
  if (end > i + 1) {
    let w = -1;
    for (const x of ls.slice(i + 1, end)) if (trimSpace(x.s) !== '' && (w < 0 || indentWidth(x.s) < w)) w = indentWidth(x.s);
    for (const x of ls.slice(i + 1, end)) nested += dedent(x.s, w) + '\n';
  }
  const meta = datesMeta(datesOf(content), at.tags);
  meta.title = title;
  const c = tplCreate({ path: np, kind: 'markdown', tplPath: tp.path, tpl: tp.note, vars, own: meta });
  if (tp.note) c.extra = nested;
  else {
    c.fallback = '# ' + title + '\n';
    if (nested !== '') c.fallback += '\n' + nested;
  }
  const { step, cursor } = buildCreate(c, ctx);
  const steps: RawStep[] = [step];

  // the task becomes a link + its tokens + ^id
  const link = promoteLink(inp, ctx, note, np, title);
  let repl = link;
  const kept = keptTokens(content);
  if (kept.length) repl += ' ' + kept.join(' ');
  repl += ' ^' + id;
  const regionEnd = end > i + 1 ? ls[end - 1].cEnd : l.cEnd;
  const es: Edit[] = [];
  const e = diffRange(text.slice(l.contentStart, regionEnd), repl, l.contentStart);
  if (e) es.push(e);
  steps.push({ note, text, edits: es });
  const after = scanMarkdown(apply(text, es));
  const res: Record<string, unknown> = { note: np, link, task: lineAddrOf(after, i, isTask) };
  if (tp.path !== '') res.template = tp.path;
  if (cursor >= 0) res.cursor = cursor;
  return { steps, result: res };
};
