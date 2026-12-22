// The links helpers' client side (links contract §3, §4): `links.convert`
// (wikilinks → explicit markdown links, one note or the whole book) and
// `note.move` (rename / move a note and rewrite every link to it).
//
// Lazy chunk: the palette, the hover card, `:links convert` and the
// explorer's rename / move load it on first use, with the planners.
//
//   - a note open in a live session is planned HERE against its live
//     text and applied in ONE transaction with origin `lumi:op` (one undo
//     step, SPEC-OPS §11);
//   - anything else (the whole book, a note nobody has open, every move)
//     goes through the executor: a dry run for the preview, then the
//     write as one changeset with "Desfazer" (SPEC-OPS §12).

import { ops as runOps } from './api.ts';
import { ApiError, type NoteSummary } from './types.ts';
import { applyAsOp } from './editor-boot.ts';
import type { EditorSession } from './editor-session.svelte.ts';
import { runMulti } from './ops/run.ts';
import { scanLinks } from './ops/links.ts';
import { markdownNoteLink } from './link-format.ts';
import type { OpResultWire, OpsResponse } from './ops-wire.ts';
import type { MultiOutput } from './ops/plan.ts';
import { fmt, locale } from './i18n/core.svelte.ts';
import tl from './i18n/catalog/links.ts';

export interface SkippedLink {
  note: string;
  line: number;
  text: string;
  reason: 'missing' | 'ambiguous' | 'unsupported';
}

export interface ConvertResult {
  converted: number;
  skipped: SkippedLink[];
  notes_changed: number;
}

export interface ConvertTarget {
  text?: string;
  line?: number;
  col?: number;
}

export interface MovePreview {
  from: string;
  to: string;
  /** Links rewritten, per note (the moved note's own links included). */
  rewritten: Array<{ note: string; count: number }>;
  /** With relink own: the links left in other notes. */
  left?: Array<{ note: string; count: number }>;
}

/** Links and notes a move would touch ("Atualizar N links em M notas"). */
export function moveCounts(p: Pick<MovePreview, 'rewritten'>[]): { links: number; notes: number } {
  const per = new Map<string, number>();
  for (const m of p) for (const r of m.rewritten) per.set(r.note, (per.get(r.note) ?? 0) + r.count);
  let links = 0;
  for (const c of per.values()) links += c;
  return { links, notes: per.size };
}

/** The ones in notes the move leaves where they are: what "Só mover" is
 *  about. A moved note's own links are always kept working. */
export function otherNotes(p: Pick<MovePreview, 'from' | 'to' | 'rewritten'>[]): { links: number; notes: number } {
  const moved = new Set(p.flatMap((m) => [m.from, m.to]));
  return moveCounts(p.map((m) => ({ rewritten: m.rewritten.filter((r) => !moved.has(r.note)) })));
}

export const notePath = (n: Pick<NoteSummary, 'id' | 'path'>): string => n.path || n.id + '.md';

/** pt-BR text of an executor failure. */
export function opsErrorText(e: unknown, fallback: string): string {
  if (e instanceof ApiError) {
    if (e.status === 404 || e.status === 405 || e.status === 501 || e.code === 'unknown_op') return tl.convert.unsupported;
    // message_pt is the server's pt-BR copy: English shows the client's own message.
    return (locale() === 'pt-BR' ? e.body?.message_pt : '') || fallback;
  }
  return fallback;
}

function firstResult(r: OpsResponse): OpResultWire {
  const res = r.results[0];
  if (!res) throw new Error(tl.convert.emptyResponse);
  if (!res.ok) throw new ApiError(422, { error: res.error?.code ?? 'failed', message_pt: res.error?.message_pt ?? tl.convert.opFailed } as never);
  return res;
}

// ---- links.convert ---------------------------------------------------------------

export interface ConvertPlan {
  scope: 'note' | 'book';
  result: ConvertResult;
  /** Write it. Returns the changeset id (executor) or null (live session). */
  apply(): Promise<{ changesetID?: string; result: ConvertResult }>;
}

interface ConvertArgs {
  scope: 'note' | 'book';
  note?: string;
  targets?: ConvertTarget[];
  to?: 'markdown' | 'wiki';
}

/** Plans links.convert on a live session's text (note scope). */
function planLive(session: EditorSession, path: string, list: readonly NoteSummary[], args: ConvertArgs): MultiOutput {
  const r = runMulti('links.convert', { notes: { [path]: { text: session.ytext.toString() } }, paths: list.map(notePath) }, args, {});
  if (!r.ok) throw new ApiError(422, { error: r.error.code, message_pt: r.error.message_pt } as never);
  return r.out;
}

/**
 * The preview of a conversion. `live`: the note's open session (note
 * scope only); without it the executor's dry run answers.
 */
export async function planConvert(vaultID: string, list: readonly NoteSummary[], args: ConvertArgs, live: EditorSession | null): Promise<ConvertPlan> {
  const wire = { ...args, to: args.to ?? 'markdown' };
  if (args.scope === 'note' && live && !live.readOnly && args.note) {
    const path = args.note;
    const out = planLive(live, path, list, wire);
    return {
      scope: 'note',
      result: out.result as ConvertResult,
      apply: async () => {
        // Re-plan on the text as it is now (it may have moved on).
        const now = planLive(live, path, list, wire);
        const step = now.steps.find((s) => s.note === path);
        if (step && step.edits.length) applyAsOp(live, step.edits);
        return { result: now.result as ConvertResult };
      },
    };
  }
  const call = [{ op: 'links.convert', args: wire }];
  const dry = await runOps(vaultID, call, { dryRun: true });
  const result = firstResult(dry).result as ConvertResult;
  return {
    scope: args.scope,
    result,
    apply: async () => {
      const r = await runOps(vaultID, call);
      return { changesetID: r.changeset_id, result: firstResult(r).result as ConvertResult };
    },
  };
}

/** The wikilink(s) in `text` that a rendered `[[…]]` (its routed form
 *  `target#heading`, no alias) came from: `{text}` targets. */
export function wikiTargetsFor(text: string, raw: string): ConvertTarget[] {
  const want = raw.trim();
  const seen = new Set<string>();
  for (const l of scanLinks(text, 0)) {
    if (!l.wiki || l.embed) continue;
    const r = l.target + (l.hasFrag ? '#' + l.frag : '');
    if (r.trim() === want) seen.add(text.slice(l.start, l.end));
  }
  return [...seen].map((t) => ({ text: t }));
}

/**
 * An ambiguous wikilink made explicit for the note the user picked: each
 * `[[…]]` in `text` whose routed form is `raw` becomes a markdown link to
 * `to` (fragment and alias kept). One ranged edit per link.
 */
export function explicitLinkEdits(text: string, raw: string, fromPath: string, to: { path: string; title?: string | null }): Array<{ from: number; to: number; insert: string }> {
  const want = raw.trim();
  const out: Array<{ from: number; to: number; insert: string }> = [];
  for (const l of scanLinks(text, 0)) {
    if (!l.wiki || l.embed || (l.target + (l.hasFrag ? '#' + l.frag : '')).trim() !== want) continue;
    const alias = l.hasAlias ? l.alias.trim() : '';
    out.push({ from: l.start, to: l.end, insert: markdownNoteLink(fromPath, to, { ...(l.hasFrag ? { fragment: l.frag } : {}), ...(alias ? { alias } : {}) }) });
  }
  return out;
}

// ---- note.move -------------------------------------------------------------------

export interface MovePlan {
  moves: MovePreview[];
  counts: { links: number; notes: number };
  /** Of these, the ones in notes that stay. */
  others: { links: number; notes: number };
  /** Write the moves (+ rewrites), one changeset per request. `own`: only
   *  the moved notes' own links (`left`: the others that would follow). */
  apply(relink?: 'own'): Promise<{ changesets: string[]; left: { links: number; notes: number } }>;
}

/** Ops in one request (SPEC-OPS §10). */
export const MAX_OPS = 100;

/** A server older than registry 1.14.0 refuses `relink`: nothing moved.
 *  Never sent again without it, which would rewrite other notes. */
export function relinkUnsupported(e: unknown): boolean {
  return e instanceof ApiError && e.status === 422 && e.code === 'invalid_args' && JSON.stringify(e.body.details?.errors ?? '').includes('relink');
}

/** The links `own` left pointing at the old paths. A note the same request
 *  moves later has them fixed by its own move. */
function leftBehind(p: MovePreview[]): { links: number; notes: number } {
  return moveCounts(p.map((m, i) => {
    const later = new Set(p.slice(i + 1).map((x) => x.from));
    return { rewritten: (m.left ?? []).filter((r) => !later.has(r.note)) };
  }));
}

/** Dry-runs `note.move` for each `{path, to}`: one request, one changeset,
 *  or as many as the notes need. */
export async function planMoves(vaultID: string, moves: Array<{ path: string; to: string }>): Promise<MovePlan> {
  const run = async (relink: 'own' | undefined, dryRun: boolean): Promise<{ previews: MovePreview[]; changesets: string[] }> => {
    const calls = moves.map((m) => ({ op: 'note.move', args: { path: m.path, to: m.to, ...(relink ? { relink } : {}) } }));
    // Links between notes moved with own only hold inside one request.
    if (relink && calls.length > MAX_OPS) throw new Error('relink own takes one request');
    const previews: MovePreview[] = [];
    const changesets: string[] = [];
    try {
      for (let i = 0; i < calls.length; i += MAX_OPS) {
        const r = await runOps(vaultID, calls.slice(i, i + MAX_OPS), dryRun ? { dryRun } : {});
        const bad = r.results.find((x) => !x.ok);
        if (bad) throw new ApiError(422, { error: bad.error?.code ?? 'failed', message_pt: bad.error?.message_pt ?? tl.convert.moveFailed } as never);
        previews.push(...r.results.map((x) => x.result as MovePreview));
        if (r.changeset_id) changesets.push(r.changeset_id);
      }
    } catch (e) {
      if (dryRun || !previews.length) throw e;
      throw new Error(`${fmt(tl.move.partly, { done: previews.length, total: calls.length })} ${opsErrorText(e, tl.convert.moveFailed)}`);
    }
    return { previews, changesets };
  };
  const { previews } = await run(undefined, true);
  return {
    moves: previews,
    counts: moveCounts(previews),
    others: otherNotes(previews),
    apply: async (relink) => {
      const r = await run(relink, false);
      return { changesets: r.changesets, left: leftBehind(r.previews) };
    },
  };
}

/** The executor cannot run note.move (older server): use the plain PATCH. */
export function moveUnsupported(e: unknown): boolean {
  return e instanceof ApiError && (e.status === 404 || e.status === 405 || e.status === 501 || e.code === 'unknown_op' || e.body?.error === 'unknown_op');
}

// ---- links.convert {part: frontmatter} (SPEC-PROJECTS-V2 §3.4, Option A) ---------

/** One planned rewrite of a frontmatter reference. */
export interface RefChange {
  note: string;
  key: string;
  from: string;
  to: string;
}

export interface RefSkip {
  note: string;
  key: string;
  line?: number;
  text: string;
  reason: string;
}

export interface RefConvertResult {
  converted: number;
  notes_changed: number;
  skipped: RefSkip[];
  changes?: RefChange[];
}

export interface RefConvertPlan {
  result: RefConvertResult;
  changes: RefChange[];
  /** Runs it: one changeset (revertable). */
  apply(): Promise<{ changesetID?: string; result: RefConvertResult }>;
}

/**
 * The book's one-shot reference migration: a dry run lists every
 * `{note, key, from, to}` and the skipped values; `apply` writes them as
 * one changeset through the executor (bound books; the server owns the
 * whole-book index). A re-run plans nothing.
 */
export async function planConvertRefs(vaultID: string): Promise<RefConvertPlan> {
  const args = { scope: 'book' as const, part: 'frontmatter' as const, to: 'markdown' as const };
  const dry = await runOps(vaultID, [{ op: 'links.convert', args: { ...args, dry_run: true } }], { dryRun: true });
  const result = firstResult(dry).result as RefConvertResult;
  const changes = result.changes ?? [];
  return {
    result,
    changes,
    apply: async () => {
      const r = await runOps(vaultID, [{ op: 'links.convert', args }]);
      return { changesetID: r.changeset_id, result: firstResult(r).result as RefConvertResult };
    },
  };
}
