// Issue writes from the project surfaces (projects v2 §2): every write
// is ONE op through the executor = one changeset = one "Desfazer".
//
//   issue.set    one frontmatter field (properties header, card detail)
//   issue.create a new issue note + its card exactly where the user typed
//                (board + lane + index; quick add / o / O on a project board)
//   issue.move   a card move on a project board that also sets the
//                issue's status to the destination lane (lumi-spec 1.6.0)
//   card.promote batch "Converter cartões em issues"
//
// Lazy chunk (project views and project boards only).

import { ops, isNetworkError } from '../api.ts';
import { ApiError } from '../types.ts';
import { offerUndo } from '../headless-undo.ts';
import { editorSettings } from '../editor-settings.svelte.ts';
import type { OpCallWire } from '../ops-wire.ts';
import type { IssueField } from './api.ts';

export type IssueWrite = { ok: true; result?: unknown; changeset?: string } | { ok: false; error: string };

const FIELD_PT: Partial<Record<IssueField, string>> = {
  title: 'Título', status: 'Status', assignee: 'Responsável', est: 'Estimativa', due: 'Prazo', start: 'Início', target: 'Alvo',
  priority: 'Prioridade', labels: 'Rótulos', epic: 'Épico', milestone: 'Marco', sprint: 'Sprint',
};

async function run(vaultID: string, calls: OpCallWire[], undo: string | null, onUndone?: () => void): Promise<IssueWrite> {
  try {
    const r = await ops(vaultID, calls, { linkStyle: editorSettings.value.linkFormat });
    const bad = r.results.find((x) => !x?.ok);
    if (bad) return { ok: false, error: bad.error?.message_pt ?? 'A operação falhou.' };
    if (undo) offerUndo(vaultID, r.changeset_id, undo, onUndone);
    return { ok: true, result: r.results[r.results.length - 1]?.result, changeset: r.changeset_id };
  } catch (e) {
    if (isNetworkError(e)) return { ok: false, error: 'Sem conexão: tente de novo.' };
    return { ok: false, error: e instanceof ApiError ? (e.body?.message_pt ?? e.message) : 'A operação falhou.' };
  }
}

/** `issue.set {issue, field, value}` (null unsets). */
export function setIssueField(vaultID: string, issue: string, field: IssueField, value: unknown, onUndone?: () => void): Promise<IssueWrite> {
  return run(vaultID, [{ op: 'issue.set', args: { issue, field, value } }], `${FIELD_PT[field] ?? field} atualizado.`, onUndone);
}

/** `issue.create` with its card at `board` / `lane` / `index`. */
export function createIssueAt(
  vaultID: string,
  a: { project: string; title: string; board: string; lane: string; index?: number },
  onUndone?: () => void,
): Promise<IssueWrite> {
  const args: Record<string, unknown> = { project: a.project.replace(/\/?project\.md$/, ''), title: a.title.trim(), board: a.board, lane: a.lane };
  if (a.index != null) args.index = a.index;
  return run(vaultID, [{ op: 'issue.create', args }], 'Issue criada.', onUndone);
}

/** `issue.move` a card (addressed on `from`) to a lane (and index). */
export function moveIssueCard(
  vaultID: string,
  a: { from: string; card: Record<string, unknown>; toLane: string; toLaneIndex?: number; toIndex?: number; board?: string },
  onUndone?: () => void,
): Promise<IssueWrite> {
  const args: Record<string, unknown> = { card: a.card, from: a.from, to_lane: a.toLaneIndex != null ? { title: a.toLane, i: a.toLaneIndex } : { title: a.toLane } };
  if (a.toIndex != null) args.to_index = a.toIndex;
  if (a.board) args.board = a.board;
  return run(vaultID, [{ op: 'issue.move', args }], `Movida para ${a.toLane}.`, onUndone);
}

/** Batch "Converter cartões em issues": one changeset of card.promote. */
export function promoteCards(vaultID: string, board: string, cards: Record<string, unknown>[], onUndone?: () => void): Promise<IssueWrite> {
  const calls: OpCallWire[] = cards.map((card) => ({ op: 'card.promote', args: { board, card } }));
  return run(vaultID, calls, `${cards.length} cartões viraram issues.`, onUndone);
}
