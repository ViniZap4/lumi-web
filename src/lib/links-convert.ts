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
import type { OpErrorWire, OpResultWire, OpsResponse } from './ops-wire.ts';
import type { MultiOutput } from './ops/plan.ts';
import { locale } from './i18n/core.svelte.ts';
import tl from './i18n/catalog/linksUi.ts';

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
  /** With relink own: the links left in other notes. With either: the
   *  transclusions that no wikilink can write to the new path. */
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

/** A 404 that names no results: the server has no executor. With them, the
 *  executor answered, about a note that is not there. */
const noExecutor = (e: ApiError): boolean => e.status === 405 || e.status === 501 || e.code === 'unknown_op' || (e.status === 404 && !Array.isArray(e.body?.results));

/** pt-BR text of an executor failure. */
export function opsErrorText(e: unknown, fallback: string): string {
  if (e instanceof ApiError) {
    if (noExecutor(e)) return tl.convert.unsupported;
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
  /** Write the moves (+ rewrites) as one changeset. `own`: only the moved
   *  notes' own links. `key` names this write: sent again, the same one. */
  apply(relink?: 'own', key?: string): Promise<MoveOutcome>;
}

/** The server moves note by note: some can fail with the others written. */
export interface MoveOutcome {
  changesetID?: string;
  moved: number;
  /** The first failure (null: all moved). */
  failed: ApiError | null;
  /** The links that would have followed, and stayed. */
  left: { links: number; notes: number };
}

/** Notes one request moves (SPEC-OPS §10). Never in parts: the server also
 *  limits operations per minute, and links between them would break. */
export const MAX_OPS = 100;

/** A server older than registry 1.14.0 refuses `relink`: nothing moved.
 *  Never sent again without it, which would rewrite other notes. */
export function relinkUnsupported(e: unknown): boolean {
  return e instanceof ApiError && e.status === 422 && e.code === 'invalid_args' && JSON.stringify(e.body.details?.errors ?? '').includes('relink');
}

/** The links left pointing at the old paths. With `own`, a note the same
 *  request moved later had them fixed by its own move; without, these are
 *  transclusions that nothing can write, and no move fixes them. */
function leftBehind(p: MovePreview[], own: boolean): { links: number; notes: number } {
  return moveCounts(p.map((m, i) => {
    const later = new Set(p.slice(i + 1).map((x) => x.from));
    return { rewritten: (m.left ?? []).filter((r) => !own || !later.has(r.note)) };
  }));
}

/** Dry-runs `note.move` for each `{path, to}` (one request, one changeset). */
export async function planMoves(vaultID: string, moves: Array<{ path: string; to: string }>): Promise<MovePlan> {
  const calls = (relink?: 'own') => moves.map((m) => ({ op: 'note.move', args: { path: m.path, to: m.to, ...(relink ? { relink } : {}) } }));
  const failure = (e: OpErrorWire | undefined) => new ApiError(422, { error: e?.code ?? 'failed', message_pt: e?.message_pt ?? tl.convert.moveFailed } as never);
  /** One result per move, or it is not the executor's answer. */
  const whole = (r: OpsResponse): OpsResponse => {
    if (r.results.length !== moves.length) throw new ApiError(200, { error: 'invalid_json' } as never);
    return r;
  };
  const dry = whole(await runOps(vaultID, calls(), { dryRun: true }));
  const previews = dry.results.map((res) => {
    if (!res.ok) throw failure(res.error);
    return res.result as MovePreview;
  });
  return {
    moves: previews,
    counts: moveCounts(previews),
    others: otherNotes(previews),
    apply: async (relink, key) => {
      const r = whole(await runOps(vaultID, calls(relink), { key }));
      const ok = r.results.filter((x) => x.ok).map((x) => x.result as MovePreview);
      const bad = r.results.find((x) => !x.ok);
      if (bad && !ok.length && !r.changeset_id) throw failure(bad.error);
      return { changesetID: r.changeset_id, moved: ok.length, failed: bad ? failure(bad.error) : null, left: leftBehind(ok, relink === 'own') };
    },
  };
}

/** The executor cannot run note.move (older server): use the plain PATCH. */
export function moveUnsupported(e: unknown): boolean {
  return e instanceof ApiError && noExecutor(e);
}

/** A note of the move is not where the list says (or out of sight). */
export function moveStale(e: unknown): boolean {
  return e instanceof ApiError && (e.code === 'not_found' || e.status === 404) && !noExecutor(e);
}

/** Why a move failed, on a server that has the op (`moveUnsupported` is
 *  asked first): never "no converter". */
export function moveErrorText(e: unknown): string {
  if (moveStale(e)) return tl.move.stale;
  return moveUnsupported(e) ? tl.convert.moveNoteFailed : opsErrorText(e, tl.convert.moveNoteFailed);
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
