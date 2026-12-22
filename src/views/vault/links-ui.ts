// The links helpers' actions (links contract §3–§4), lazy: the
// converter (palette, hover card, context menu, `:links convert`) and the
// rename / move through `note.move`. links.svelte.ts holds the dialog
// state and forwards here on first use.

import { vaults } from '../../lib/vaults.svelte.ts';
import { notes } from '../../lib/notes.svelte.ts';
import { toasts } from '../../lib/toasts.svelte.ts';
import { editHeadless, editorPool } from '../../lib/editor-boot.ts';
import { getNoteContent } from '../../lib/api.ts';
import { busyText, offerUndo, paced } from '../../lib/headless-undo.ts';
import { neverRan } from '../../lib/refusal.ts';
import { saving } from '../../lib/unsaved.ts';
import { ulid } from '../../lib/ops-wire.ts';
import * as m from '../../lib/links-convert.ts';
import type { NoteSummary } from '../../lib/types.ts';
import type { Workspace } from './workspace.svelte.ts';
import { skipReason } from './links-copy.ts';
import { fmt, plural } from '../../lib/i18n/core.svelte.ts';
import tl from '../../lib/i18n/catalog/links.ts';
import tc from '../../lib/i18n/catalog/common.ts';

type Plan = Awaited<ReturnType<typeof m.planConvert>>;


export async function convert(ws: Workspace, scope: 'note' | 'book', o: { noteID?: string | null; targets?: m.ConvertTarget[] } = {}): Promise<void> {
  const vid = vaults.selectedID;
  if (!vid) return;
  if (ws.readOnlyBook) return void ws.flash(tl.convert.readOnly, 'warn');
  const id = scope === 'note' ? (o.noteID ?? ws.noteUnderFocus()) : null;
  const note = id ? notes.list.find((n) => n.id === id) : null;
  if (scope === 'note' && !note) return void ws.flash(tl.convert.openNote, 'warn');
  if (note && !/\.md$/i.test(m.notePath(note))) return void ws.flash(tl.convert.markdownOnly, 'warn');
  if (scope === 'book' && ws.structuralOffline) return void ws.flash(tl.convert.bookOffline, 'warn');
  const live = note ? editorPool.peek(vid, note.id) : null;
  let plan: Plan;
  try {
    plan = await m.planConvert(vid, notes.list, { scope, ...(note ? { note: m.notePath(note) } : {}), ...(o.targets ? { targets: o.targets } : {}) }, live);
  } catch (e) {
    return void ws.flash(m.opsErrorText(e, tl.convert.readFailed), 'warn');
  }
  if (o.targets) {
    const r = plan.result;
    if (r.converted === 0) {
      const why = r.skipped[0] ? skipReason(r.skipped[0].reason) : tl.convert.alreadyExplicit;
      return void ws.flash(fmt(tl.convert.notConverted, { why }), 'warn');
    }
    await apply(ws, plan, vid);
    return;
  }
  const title = note ? note.title?.trim() || m.notePath(note).split('/').pop()!.replace(/\.md$/i, '') : (vaults.selected?.name ?? tl.convert.book);
  const L = ws.links;
  L.dialog = {
    kind: 'convert',
    scope,
    title,
    converted: plan.result.converted,
    notesChanged: plan.result.notes_changed,
    skipped: plan.result.skipped,
    busy: false,
    error: null,
    run: async () => {
      const d = L.dialog;
      if (!d || d.kind !== 'convert' || d.busy) return;
      d.busy = true;
      const ok = await apply(ws, plan, vid, (msg) => {
        d.busy = false;
        d.error = msg;
      });
      if (ok) L.dialog = null;
    },
  };
}

async function apply(ws: Workspace, plan: Plan, vid: string, fail?: (msg: string) => void): Promise<boolean> {
  try {
    const out = await plan.apply();
    const n = out.result.converted;
    const text = n === 0 ? tl.convert.none : plan.scope === 'book' ? fmt(tl.convert.doneInNotes, { links: plural(tl.convert.converted, n), notes: plural(tc.count.notes, out.result.notes_changed) }) : plural(tl.convert.converted, n);
    if (out.changesetID) {
      offerUndo(vid, out.changesetID, text, () => void notes.refresh());
      void notes.refresh();
    } else toasts.push(n ? fmt(tl.convert.withUndo, { text }) : text, 'info');
    return true;
  } catch (e) {
    const msg = m.opsErrorText(e, tl.convert.failed);
    if (fail) fail(msg);
    else ws.flash(msg, 'warn');
    return false;
  }
}

/** One rendered wikilink (`raw` = its routed `target#heading`) in the
 *  note at `fromPath`: the hover card / context menu action. */
export async function convertOne(ws: Workspace, raw: string, fromPath: string): Promise<void> {
  const vid = vaults.selectedID;
  const note = notes.list.find((n) => m.notePath(n) === fromPath);
  if (!vid || !note) return;
  const live = editorPool.peek(vid, note.id);
  let text = live?.ytext.toString() ?? null;
  if (text == null) {
    try {
      text = (await getNoteContent(vid, note.id)).body ?? '';
    } catch {
      return void ws.flash(tl.convert.readNoteFailed, 'warn');
    }
  }
  const targets = m.wikiTargetsFor(text, raw);
  if (!targets.length) return void ws.flash(tl.convert.notFound, 'warn');
  await convert(ws, 'note', { noteID: note.id, targets });
}

/** An ambiguous wikilink → an explicit markdown link to the note the
 *  user picked in the hover card (links contract §1). */
export async function pickTarget(ws: Workspace, raw: string, fromPath: string, toPath: string): Promise<void> {
  const vid = vaults.selectedID;
  const note = notes.list.find((n) => m.notePath(n) === fromPath);
  const to = notes.list.find((n) => m.notePath(n) === toPath);
  if (!vid || !note || !to) return;
  const r = await editHeadless(vid, note.id, (text) => {
    const es = m.explicitLinkEdits(text, raw, fromPath, { path: m.notePath(to), title: to.title });
    return es.length ? es : tl.convert.notFound;
  });
  if ('error' in r) ws.flash(r.error, 'warn');
  else ws.flash(fmt(tl.convert.pointsTo, { path: toPath }));
}

/** The text of the note at `from` for a copy of it in `dir`: its relative
 *  links and images keep pointing at the same files. `unread`: the book's
 *  files could not be listed and some of them are named here. */
export async function relinkCopy(vid: string, body: string, from: string, dir: string): Promise<{ body: string; unread: boolean }> {
  const [{ LinkIndex, isInternalDest, relinkBody, scanLinks }, { fileStore }, { hrefPath }, { pathKind }] = await Promise.all([import('../../lib/ops/links.ts'), import('../../lib/attachments/store.ts'), import('../../lib/link-resolve.ts'), import('../../lib/suggest/scan.ts')]);
  const files = await fileStore().files(vid).catch(() => null);
  const isFile = (dest: string) => isInternalDest(dest) && !!pathKind(hrefPath(dest)) && !hrefPath(dest).startsWith('/');
  return {
    body: relinkBody(new LinkIndex([...notes.list.map(m.notePath), ...(files ?? []).map((f) => f.path)]), body, from, dir ? `${dir}/n.md` : 'n.md'),
    unread: !files && scanLinks(body, 0).some((l) => !l.wiki && isFile(l.dest)),
  };
}

/** The pause the write of a move waits for (seconds): its dry run and the
 *  write count apart in the server's limit, so a big folder always meets one,
 *  and starting over would only ask for another. */
const WRITE_PAUSE_S = 60;
/** A part that failed takes longer to read. */
const PARTLY_MS = 20_000;

/**
 * Move notes of the book `vid` through `note.move` (links contract §4): a
 * dry run counts the links to rewrite, "Atualizar N links em M notas" asks
 * about the ones in OTHER notes (default on; none: no question), then ONE
 * changeset moves and rewrites, with "Desfazer". "Só mover" leaves those
 * alone and still rewrites the moved notes' own (relink own, SPEC-OPS §7.8);
 * an older server cannot, which is said, and the choice is every link or
 * nothing.
 * `fallback`: the caller does the plain PATCH (a server without the op, or
 * "Só mover" with no own link to keep); `cancel`: the caller does nothing
 * more (called off, or the write failed, all or in part, and a toast says so).
 */
export async function moveWithLinks(ws: Workspace, vid: string, moves: Array<{ note: NoteSummary; to: string }>, label: string): Promise<'done' | 'fallback' | 'cancel'> {
  const failed = (e: unknown): string => busyText(e) ?? m.moveErrorText(e);
  /** After a wait, or a write: the explorer that asked may be closed. */
  const tell = (text: string): 'cancel' => (toasts.push(text, 'warn', PARTLY_MS), 'cancel');
  let waited = false;
  const refuse = (text: string): 'cancel' => {
    if (waited) return tell(text);
    throw new Error(text);
  };
  const paths = moves.map((x) => ({ path: m.notePath(x.note), to: x.to }));
  const many = moves.length > m.MAX_OPS;
  let plan: Awaited<ReturnType<typeof m.planMoves>>;
  try {
    // Too many: one is asked about, to know whether the server has the op.
    plan = await paced(() => m.planMoves(vid, many ? paths.slice(0, 1) : paths), undefined, () => (waited = true));
  } catch (e) {
    if (m.moveUnsupported(e)) return 'fallback';
    if (m.moveStale(e)) {
      void notes.refresh();
      // The row that asked goes with the refresh: a toast.
      if (!many) return tell(failed(e));
    }
    if (!many) return refuse(failed(e));
  }
  if (many) return refuse(fmt(tl.move.tooMany, { n: moves.length, max: m.MAX_OPS }));
  plan = plan!;
  const choice = await ws.links.confirmMove(label, plan.others);
  if (choice === null) return 'cancel';

  /** null: it failed, and that was said. */
  const write = async (relink?: 'own'): Promise<m.MoveOutcome | null> => {
    const key = ulid();
    try {
      return await saving(paced(() => plan.apply(relink, key), WRITE_PAUSE_S, (s) => ws.flash(plural(tl.move.waiting, s), 'info')));
    } catch (e) {
      if (relink && m.relinkUnsupported(e)) throw e;
      tell(neverRan(e) ? failed(e) : tl.move.unknown);
      return null;
    } finally {
      void notes.refresh();
    }
  };
  let own = choice === 'skip';
  let done: m.MoveOutcome | null;
  try {
    done = await write(own ? 'own' : undefined);
  } catch (e) {
    if (!m.relinkUnsupported(e)) throw e;
    if (plan.counts.links === plan.others.links) return 'fallback';
    if (!(await ws.links.confirmMoveAll(label, plan.others))) return 'cancel';
    own = false;
    done = await write();
  }
  if (!done) return 'cancel';
  const { changesetID } = done;
  const left = own && done.left.links ? plural(tl.move.left, done.left.links, { notes: plural(tc.count.notes, done.left.notes) }) : '';
  const undo = (text: string, tone: 'info' | 'warn', ms?: number) =>
    changesetID ? offerUndo(vid, changesetID, text, () => void notes.refresh(), tone, ms) : ws.flash(text, tone);
  if (done.failed) {
    const why = m.opsErrorText(done.failed, tl.convert.moveFailed);
    const what = done.moved ? fmt(tl.move.partly, { done: done.moved, total: moves.length, why }) : fmt(tl.move.broken, { why });
    undo([what, left && `${left}.`, own && tl.move.leftFailed].filter(Boolean).join(' '), 'warn', PARTLY_MS);
    return 'cancel';
  }
  const links = plan.counts.links;
  undo([plural(tl.move.moved, moves.length), own ? left : links ? plural(tl.move.updated, links) : ''].filter(Boolean).join(' · '), 'info');
  return 'done';
}
