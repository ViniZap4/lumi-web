// Comments as [!comment] callouts (docs/SPEC-QUADRO-VIVO.md §10), port of
// go/ops comments.go:
//
//   > [!comment]- @vinizap (agente) · 2026-12-07 21:20 · editado · re ^c1 ^c2
//   > body (markdown)
//
// A comment is a top-level callout of kind `comment` (any case) whose
// title matches the header grammar; anything else of that kind is
// malformed (rendered, never edited by ops). Threads are flat: a root and
// its replies (`re ^<root>`). Resolved = folded (`[!comment]-`), the root
// decides. comment.* planners edit only inside comment blocks and the
// section heading they create. Vectors: vectors/quadro/comments.json.

import { ErrInvalidArgs, ErrStaleAddress, argStr, argsObj, eolOf, errf, trimSet, trimSpace, utf8Len, type OpError, type PlanCtx } from './core.ts';
import { diffRange, type Edit } from './edits.ts';
import { ctxWallNow } from './instant.ts';
import { needMarkdown, scanMarkdown, type MdLine } from './markdown-ops.ts';
import { foldStatus } from './status.ts';
import type { Plan } from './plan.ts';

/** The default section heading (book setting comments.heading). */
export const CommentsHeading = 'Comentários';

/** One parsed comment. Lines are 1-based and inclusive. */
export interface Comment {
  line: number;
  end_line: number;
  malformed?: boolean;
  id?: string;
  author?: string;
  agent: boolean;
  /** `YYYY-MM-DD HH:MM`, floating in the book zone. */
  at?: string;
  edited: boolean;
  /** '' | '-' (resolved) | '+'. */
  fold: string;
  re?: string;
  body?: string;
}

/** A parsed comment with its offsets (planners only). */
interface CommentBlock extends Comment {
  /** The title after the kind and fold sign (what header_sha256 hashes). */
  header: string;
  start: number;
  end: number;
  headerStart: number;
  foldAt: number;
  bodyStart: number;
  bodyEnd: number;
  lastLineCEnd: number;
  lineIdx: number;
  endIdx: number;
}

/** A root and its replies in document order. */
export interface CommentThread {
  root: string;
  replies: string[];
  resolved: boolean;
  /** The root was deleted ("resposta a um comentário removido"). */
  root_missing?: boolean;
}

const reCommentHead = /^>[ \t]?\[!([A-Za-z]+)\]([+-]?)(.*)$/d;
const reCommentID = 'c[1-9][0-9]{0,8}';
const reCommentTtl = new RegExp(
  '^@([A-Za-z0-9._-]{1,64})( \\(agente\\))? · (\\d{4}-\\d{2}-\\d{2}) (\\d{2}:\\d{2})( · editado)?(?: · re \\^(' + reCommentID + '))? \\^(' + reCommentID + ')$',
);
const reBodyTailID = /(^|[ \t])\^([A-Za-z0-9-]+)$/;
const reBodyTailEsc = /(^|[ \t])\\\^([A-Za-z0-9-]+)$/;
const reCommentAuthor = /^[A-Za-z0-9._-]{1,64}$/;

function validCommentTime(d: string, hm: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  const t = /^(\d{2}):(\d{2})$/.exec(hm);
  if (!m || !t) return false;
  const [y, mo, dd] = [+m[1], +m[2], +m[3]];
  if (mo < 1 || mo > 12 || dd < 1 || +t[1] > 23 || +t[2] > 59) return false;
  const u = new Date(Date.UTC(y, mo - 1, dd));
  return u.getUTCDate() === dd && u.getUTCMonth() === mo - 1;
}

function blank(c: Pick<CommentBlock, 'line' | 'end_line' | 'start' | 'end' | 'lineIdx' | 'endIdx'>): CommentBlock {
  return { ...c, malformed: true, agent: false, edited: false, fold: '', header: '', headerStart: 0, foldAt: 0, bodyStart: 0, bodyEnd: 0, lastLineCEnd: 0 };
}

/** Every top-level [!comment] callout (well-formed or not). */
function commentBlocks(ls: MdLine[]): CommentBlock[] {
  const out: CommentBlock[] = [];
  for (let i = 0; i < ls.length; i++) {
    const l = ls[i];
    if (l.inFence) continue;
    const m = reCommentHead.exec(l.s);
    if (!m || m[1].toLowerCase() !== 'comment') continue;
    const ix = m.indices!;
    let j = i;
    while (j + 1 < ls.length && !ls[j + 1].inFence && ls[j + 1].s.startsWith('>')) j++;
    const fold = m[2];
    let title = m[3];
    const lead = title.length - title.replace(/^[ \t]+/, '').length;
    const headerStart = l.start + ix[3][0] + lead;
    title = trimSpace(title);
    const body: string[] = [];
    for (let k = i + 1; k <= j; k++) {
      let s = ls[k].s.slice(1);
      if (s.startsWith(' ')) s = s.slice(1);
      body.push(s);
    }
    if (body.length) body[body.length - 1] = body[body.length - 1].replace(reBodyTailEsc, '$1^$2');
    let bodyStart = l.end;
    let bodyEnd = l.end;
    if (j > i) {
      bodyStart = ls[i + 1].start;
      bodyEnd = ls[j].cEnd;
    }
    const t = reCommentTtl.exec(title);
    const base = { line: i + 1, end_line: j + 1, start: l.start, end: ls[j].end, lineIdx: i, endIdx: j };
    if (!t || !validCommentTime(t[3], t[4])) {
      out.push(blank(base));
      i = j;
      continue;
    }
    const c: CommentBlock = {
      ...base,
      id: t[7],
      author: t[1],
      agent: t[2] !== undefined,
      at: t[3] + ' ' + t[4],
      edited: t[5] !== undefined,
      fold,
      body: body.join('\n'),
      header: title,
      headerStart,
      foldAt: l.start + ix[1][1] + 1,
      bodyStart,
      bodyEnd,
      lastLineCEnd: ls[j].cEnd,
    };
    if (t[6]) c.re = t[6];
    out.push(c);
    i = j;
  }
  return out;
}

/** The 0-based lines inside comment callouts (progress skips them). */
export function commentLines(ls: MdLine[]): Set<number> {
  const out = new Set<number>();
  for (const c of commentBlocks(ls)) for (let k = c.lineIdx; k <= c.endIdx; k++) out.add(k);
  return out;
}

function publicComment(c: CommentBlock): Comment {
  if (c.malformed) return { line: c.line, end_line: c.end_line, malformed: true, agent: false, edited: false, fold: '' };
  const out: Comment = { line: c.line, end_line: c.end_line, id: c.id, author: c.author, agent: c.agent, at: c.at, edited: c.edited, fold: c.fold, body: c.body };
  if (c.re) out.re = c.re;
  return out;
}

/** Every comment of a note and its threads. */
export function parseComments(text: string): { comments: Comment[]; threads: CommentThread[] } {
  const cs = commentBlocks(scanMarkdown(text));
  return { comments: cs.map(publicComment), threads: commentThreads(cs) };
}

function commentThreads(cs: readonly Comment[]): CommentThread[] {
  const threads: CommentThread[] = [];
  const at = new Map<string, number>();
  const byID = new Map<string, Comment>();
  for (const c of cs) if (!c.malformed && !byID.has(c.id!)) byID.set(c.id!, c);
  for (const c of cs) {
    if (c.malformed) continue;
    const root = c.re || c.id!;
    let k = at.get(root);
    if (k === undefined) {
      k = threads.length;
      at.set(root, k);
      const r = byID.get(root);
      const th: CommentThread = { root, replies: [], resolved: r ? r.fold === '-' : c.fold === '-' };
      if (!r) th.root_missing = true;
      threads.push(th);
    }
    if (c.id !== root) threads[k].replies.push(c.id!);
  }
  return threads;
}

/** The highest well-formed id + 1 ("c1" when none). */
export function nextCommentId(text: string): string {
  return nextID(commentBlocks(scanMarkdown(text)));
}

function nextID(cs: readonly Comment[]): string {
  let max = 0;
  for (const c of cs) {
    if (c.malformed) continue;
    const n = Number(c.id!.slice(1));
    if (n > max) max = n;
  }
  return 'c' + (max + 1);
}

/** The header after the kind and fold sign. */
export function commentTitle(c: Pick<Comment, 'author' | 'agent' | 'at' | 'edited' | 're' | 'id'>): string {
  let s = '@' + c.author;
  if (c.agent) s += ' (agente)';
  s += ' · ' + c.at;
  if (c.edited) s += ' · editado';
  if (c.re) s += ' · re ^' + c.re;
  return s + ' ^' + c.id;
}

function serializeBody(body: string): string[] {
  const lines = body.split('\n');
  lines[lines.length - 1] = lines[lines.length - 1].replace(reBodyTailID, '$1\\^$2');
  return lines.map((l) => (trimSpace(l) === '' ? '>' : '> ' + l));
}

/** A comment's callout lines (no trailing EOL). */
export function serializeComment(c: Pick<Comment, 'author' | 'agent' | 'at' | 'edited' | 're' | 'id' | 'fold' | 'body'>): string {
  return ['> [!comment]' + (c.fold ?? '') + ' ' + commentTitle(c), ...serializeBody(c.body ?? '')].join('\n');
}

/** The open (unresolved) thread count of a note (the card's 💬 badge). */
export function openCommentCount(text: string): number {
  if (!/\[!comment\]/i.test(text)) return 0;
  return parseComments(text).threads.filter((t) => !t.resolved).length;
}

// ---- planners ------------------------------------------------------------------

function commentAuthor(ctx: PlanCtx): { author: string; at: string } {
  if (!reCommentAuthor.test(ctx.author)) throw errf(ErrInvalidArgs, 'ctx.author is required: a username [A-Za-z0-9._-]{1,64}');
  const w = ctxWallNow(ctx);
  if (w === '') throw errf(ErrInvalidArgs, 'ctx.now is required');
  return { author: ctx.author, at: w.slice(0, 10) + ' ' + w.slice(11, 16) };
}

function commentBody(s: string): string {
  s = trimSet(s.replaceAll('\r\n', '\n').replaceAll('\r', '\n'), '\n');
  if (trimSpace(s) === '') throw errf(ErrInvalidArgs, 'body is empty');
  if (utf8Len(s) > 64 * 1024) throw errf(ErrInvalidArgs, 'body exceeds 64 KiB');
  return s;
}

function commentsHeading(ctx: PlanCtx): string {
  const h = trimSpace(ctx.commentsHeading);
  return h !== '' ? h : CommentsHeading;
}

/** The comments section: the first heading folded to comentarios /
 *  comments (or the book's), up to the next heading of the same or a
 *  higher level. */
function commentSection(ls: MdLine[], heading: string): { head: number; end: number } | null {
  const want = new Set(['comentarios', 'comments', foldStatus(heading)]);
  for (let i = 0; i < ls.length; i++) {
    const l = ls[i];
    if (l.inFence || l.heading === 0 || !want.has(foldStatus(l.headingText))) continue;
    let end = ls.length;
    for (let j = i + 1; j < ls.length; j++) {
      if (!ls[j].inFence && ls[j].heading > 0 && ls[j].heading <= l.heading) {
        end = j;
        break;
      }
    }
    return { head: i, end };
  }
  return null;
}

/** block after line i as its own paragraph. */
function insertAfterLine(ls: MdLine[], i: number, block: string, eol: string): Edit {
  const l = ls[i];
  let ins = eol + block + eol;
  if (l.end === l.cEnd) ins = eol + ins; // the last line has no EOL
  if (i + 1 < ls.length && trimSpace(ls[i + 1].s) !== '') ins += eol;
  return { from: l.end, to: l.end, insert: ins };
}

const withEOL = (block: string, eol: string) => block.replaceAll('\n', eol);

function findComment(cs: CommentBlock[], id: string): CommentBlock | undefined {
  return cs.find((c) => !c.malformed && c.id === id);
}

function commentStale(text: string, id: string): OpError {
  return errf(ErrStaleAddress, `no comment ^${id}`, { fresh: commentListResult(text) });
}

function threadOf(cs: CommentBlock[], id: string): { root: string; thread: CommentBlock[] } {
  const c = findComment(cs, id)!;
  const root = c.re || c.id!;
  return { root, thread: cs.filter((x) => !x.malformed && (x.id === root || x.re === root)) };
}

/** A comment as comment.list returns it. */
export interface CommentView {
  id: string;
  author: string;
  agent: boolean;
  at: string;
  edited: boolean;
  resolved: boolean;
  body: string;
  line: number;
  re?: string;
}

/** comment.list's result. */
export interface CommentList {
  threads: { resolved: boolean; root: CommentView | null; root_id?: string; replies: CommentView[] }[];
  open: number;
}

/** comment.list's result for a text (also the panel's model). */
export function commentListResult(text: string): CommentList {
  const cs = commentBlocks(scanMarkdown(text));
  const ths = commentThreads(cs);
  const byID = new Map<string, CommentBlock>();
  for (const c of cs) if (!c.malformed) byID.set(c.id!, c);
  const view = (id: string, resolved: boolean): CommentView => {
    const c = byID.get(id)!;
    const v: CommentView = { id: c.id!, author: c.author!, agent: c.agent, at: c.at!, edited: c.edited, resolved, body: c.body!, line: c.line };
    if (c.re) v.re = c.re;
    return v;
  };
  const threads: CommentList['threads'] = [];
  let open = 0;
  for (const t of ths) {
    const th: CommentList['threads'][number] = { resolved: t.resolved, root: null, replies: t.replies.map((r) => view(r, t.resolved)) };
    if (!t.root_missing) th.root = view(t.root, t.resolved);
    else th.root_id = t.root;
    threads.push(th);
    if (!t.resolved) open++;
  }
  return { threads, open };
}

export function planCommentList(text: string, raw: unknown, ctx: PlanCtx): Plan {
  argsObj(raw, []);
  needMarkdown(ctx);
  return { edits: [], result: commentListResult(text) };
}

export function planCommentAdd(text: string, raw: unknown, ctx: PlanCtx): Plan {
  const a = argsObj(raw, ['body']);
  return planCommentWrite(text, argStr(a, 'body'), '', ctx);
}

export function planCommentReply(text: string, raw: unknown, ctx: PlanCtx): Plan {
  const a = argsObj(raw, ['re', 'body']);
  const re = argStr(a, 're');
  if (re === '') throw errf(ErrInvalidArgs, 're is required');
  return planCommentWrite(text, argStr(a, 'body'), re.replace(/^\^/, ''), ctx);
}

function planCommentWrite(text: string, bodyArg: string, re: string, ctx: PlanCtx): Plan {
  needMarkdown(ctx);
  const body = commentBody(bodyArg);
  const { author, at } = commentAuthor(ctx);
  const ls = scanMarkdown(text);
  const cs = commentBlocks(ls);
  const eol = eolOf(text);
  const c: Comment = { line: 0, end_line: 0, id: nextID(cs), author, agent: ctx.agent, at, edited: false, fold: '', body };
  const es: Edit[] = [];
  if (re !== '') {
    if (!findComment(cs, re)) throw commentStale(text, re);
    const { root, thread } = threadOf(cs, re);
    c.re = root;
    const last = thread[thread.length - 1];
    for (const x of thread) if (x.fold === '-') es.push({ from: x.foldAt, to: x.foldAt + 1, insert: '' }); // replying reopens
    es.push(insertAfterLine(ls, last.endIdx, withEOL(serializeComment(c), eol), eol));
  } else {
    const sec = commentSection(ls, commentsHeading(ctx));
    if (sec) {
      let at2 = sec.head;
      for (let k = sec.head + 1; k < sec.end; k++) if (trimSpace(ls[k].s) !== '') at2 = k;
      es.push(insertAfterLine(ls, at2, withEOL(serializeComment(c), eol), eol));
    } else {
      let b = '';
      if (text !== '') {
        if (!text.endsWith('\n')) b += eol;
        if (ls.length > 0 && trimSpace(ls[ls.length - 1].s) !== '') b += eol;
      }
      b += '## ' + commentsHeading(ctx) + eol + eol + withEOL(serializeComment(c), eol) + eol;
      es.push({ from: text.length, to: text.length, insert: b });
    }
  }
  return { edits: es, result: { id: c.id } };
}

function commentIDArg(raw: unknown): string {
  const a = argsObj(raw, ['id']);
  const id = argStr(a, 'id').replace(/^\^/, '');
  if (id === '') throw errf(ErrInvalidArgs, 'id is required');
  return id;
}

export function planCommentResolve(text: string, raw: unknown, ctx: PlanCtx): Plan {
  return planCommentFold(text, raw, ctx, true);
}

export function planCommentReopen(text: string, raw: unknown, ctx: PlanCtx): Plan {
  return planCommentFold(text, raw, ctx, false);
}

/** Adds (resolve) or removes (reopen) the fold sign on every comment of
 *  the thread: one character each, idempotent. */
function planCommentFold(text: string, raw: unknown, ctx: PlanCtx, resolve: boolean): Plan {
  const id = commentIDArg(raw);
  needMarkdown(ctx);
  const cs = commentBlocks(scanMarkdown(text));
  if (!findComment(cs, id)) throw commentStale(text, id);
  const es: Edit[] = [];
  for (const c of threadOf(cs, id).thread) {
    if (resolve && c.fold === '') es.push({ from: c.foldAt, to: c.foldAt, insert: '-' });
    else if (resolve && c.fold === '+') es.push({ from: c.foldAt, to: c.foldAt + 1, insert: '-' });
    else if (!resolve && c.fold === '-') es.push({ from: c.foldAt, to: c.foldAt + 1, insert: '' });
  }
  return { edits: es, result: {} };
}

/** Replaces the body and marks the header `· editado`. */
export function planCommentEdit(text: string, raw: unknown, ctx: PlanCtx): Plan {
  const a = argsObj(raw, ['id', 'body']);
  needMarkdown(ctx);
  const id = argStr(a, 'id').replace(/^\^/, '');
  const body = commentBody(argStr(a, 'body'));
  const cs = commentBlocks(scanMarkdown(text));
  const c = findComment(cs, id);
  if (!c) throw commentStale(text, id);
  const eol = eolOf(text);
  const es: Edit[] = [];
  const h = diffRange(c.header, commentTitle({ ...c, edited: true }), c.headerStart);
  if (h) es.push(h);
  const newBody = withEOL(serializeBody(body).join('\n'), eol);
  if (c.bodyStart === c.end) es.push({ from: c.lastLineCEnd, to: c.lastLineCEnd, insert: eol + newBody });
  else {
    const e = diffRange(text.slice(c.bodyStart, c.bodyEnd), newBody, c.bodyStart);
    if (e) es.push(e);
  }
  return { edits: es, result: { id } };
}

/** Removes the callout and one blank line beside it (replies stay). */
export function planCommentDelete(text: string, raw: unknown, ctx: PlanCtx): Plan {
  const id = commentIDArg(raw);
  needMarkdown(ctx);
  const ls = scanMarkdown(text);
  const cs = commentBlocks(ls);
  const c = findComment(cs, id);
  if (!c) throw commentStale(text, id);
  let from = c.start;
  let to = c.end;
  if (c.endIdx + 1 < ls.length && trimSpace(ls[c.endIdx + 1].s) === '') to = ls[c.endIdx + 1].end;
  else if (c.lineIdx > 0 && trimSpace(ls[c.lineIdx - 1].s) === '') from = ls[c.lineIdx - 1].start;
  return { edits: [{ from, to, insert: '' }], result: { id, deleted: true } };
}
