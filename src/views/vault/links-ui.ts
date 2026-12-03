// The links helpers' actions (links contract §3–§4), lazy: the
// converter (palette, hover card, context menu, `:links convert`) and the
// rename / move through `note.move`. links.svelte.ts holds the dialog
// state and forwards here on first use.

import { vaults } from '../../lib/vaults.svelte.ts';
import { notes } from '../../lib/notes.svelte.ts';
import { toasts } from '../../lib/toasts.svelte.ts';
import { editHeadless, editorPool } from '../../lib/editor-boot.ts';
import { getNoteContent } from '../../lib/api.ts';
import { offerUndo } from '../../lib/headless-undo.ts';
import * as m from '../../lib/links-convert.ts';
import type { NoteSummary } from '../../lib/types.ts';
import type { Workspace } from './workspace.svelte.ts';
import { SKIP_REASON } from './links-copy.ts';

type Plan = Awaited<ReturnType<typeof m.planConvert>>;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export async function convert(ws: Workspace, scope: 'note' | 'book', o: { noteID?: string | null; targets?: m.ConvertTarget[] } = {}): Promise<void> {
  const vid = vaults.selectedID;
  if (!vid) return;
  if (ws.readOnlyBook) return void ws.flash('Livro somente leitura: nada a converter.', 'warn');
  const id = scope === 'note' ? (o.noteID ?? ws.noteUnderFocus()) : null;
  const note = id ? notes.list.find((n) => n.id === id) : null;
  if (scope === 'note' && !note) return void ws.flash('Abra uma nota para converter os links dela.', 'warn');
  if (note && !/\.md$/i.test(m.notePath(note))) return void ws.flash('Só notas markdown têm wikilinks para converter.', 'warn');
  if (scope === 'book' && ws.structuralOffline) return void ws.flash('Sem conexão: o livro todo só converte online.', 'warn');
  const live = note ? editorPool.peek(vid, note.id) : null;
  let plan: Plan;
  try {
    plan = await m.planConvert(vid, notes.list, { scope, ...(note ? { note: m.notePath(note) } : {}), ...(o.targets ? { targets: o.targets } : {}) }, live);
  } catch (e) {
    return void ws.flash(m.opsErrorText(e, 'Não foi possível ler os links.'), 'warn');
  }
  if (o.targets) {
    const r = plan.result;
    if (r.converted === 0) {
      const why = r.skipped[0] ? SKIP_REASON[r.skipped[0].reason] : 'já é um link explícito';
      return void ws.flash(`Link não convertido: ${why}.`, 'warn');
    }
    await apply(ws, plan, vid);
    return;
  }
  const title = note ? note.title?.trim() || m.notePath(note).split('/').pop()!.replace(/\.md$/i, '') : (vaults.selected?.name ?? 'livro');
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
    const text = n === 0 ? 'Nenhum link para converter.' : `${plural(n, 'link convertido', 'links convertidos')}${plan.scope === 'book' ? ` em ${plural(out.result.notes_changed, 'nota', 'notas')}` : ''}`;
    if (out.changesetID) {
      offerUndo(vid, out.changesetID, text, () => void notes.refresh());
      void notes.refresh();
    } else toasts.push(text + (n ? ' (u desfaz)' : ''), 'info');
    return true;
  } catch (e) {
    const msg = m.opsErrorText(e, 'Não foi possível converter os links.');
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
      return void ws.flash('Não foi possível ler a nota.', 'warn');
    }
  }
  const targets = m.wikiTargetsFor(text, raw);
  if (!targets.length) return void ws.flash('Link não encontrado no texto da nota.', 'warn');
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
    return es.length ? es : 'Link não encontrado no texto da nota.';
  });
  if ('error' in r) ws.flash(r.error, 'warn');
  else ws.flash(`Link agora aponta para ${toPath}`);
}

/**
 * Move notes through `note.move` (links contract §4): a dry run counts
 * the links to rewrite, "Atualizar N links em M notas" asks (default
 * on), then ONE changeset moves and rewrites, with "Desfazer".
 * `fallback`: the caller does the plain PATCH ("Só mover", or a server
 * without the op); `cancel`: nothing happens.
 */
export async function moveWithLinks(ws: Workspace, moves: Array<{ note: NoteSummary; to: string }>, label: string): Promise<'done' | 'fallback' | 'cancel'> {
  const vid = vaults.selectedID;
  if (!vid) return 'fallback';
  let plan: Awaited<ReturnType<typeof m.planMoves>>;
  try {
    plan = await m.planMoves(vid, moves.map((x) => ({ path: m.notePath(x.note), to: x.to })));
  } catch (e) {
    if (m.moveUnsupported(e)) return 'fallback';
    throw new Error(m.opsErrorText(e, 'Não foi possível mover a nota.'));
  }
  const choice = await ws.links.confirmMove(label, plan.counts);
  if (choice === null) return 'cancel';
  if (choice === 'skip') return 'fallback';
  const r = await plan.apply();
  await notes.refresh();
  const { links } = plan.counts;
  const what = moves.length === 1 ? 'Nota movida' : `${moves.length} notas movidas`;
  const text = links ? `${what} · ${links} ${links === 1 ? 'link atualizado' : 'links atualizados'}` : what;
  if (r.changesetID) offerUndo(vid, r.changesetID, text, () => void notes.refresh());
  else ws.flash(text);
  return 'done';
}
