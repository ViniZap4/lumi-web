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
import tp from '../i18n/catalog/projects.ts';
import { fmt, plural } from '../i18n/core.svelte.ts';
import { serverText } from '../dates/server-text.ts';

export type IssueWrite = { ok: true; result?: unknown; changeset?: string } | { ok: false; error: string };

const fieldName = (f: IssueField): string => (tp.fields as Record<string, string>)[f] ?? f;

async function run(vaultID: string, calls: OpCallWire[], undo: string | null, onUndone?: () => void): Promise<IssueWrite> {
  try {
    const r = await ops(vaultID, calls, { linkStyle: editorSettings.value.linkFormat });
    const bad = r.results.find((x) => !x?.ok);
    if (bad) return { ok: false, error: serverText(bad.error?.message_pt, tp.lib.opFailed) };
    if (undo) offerUndo(vaultID, r.changeset_id, undo, onUndone);
    return { ok: true, result: r.results[r.results.length - 1]?.result, changeset: r.changeset_id };
  } catch (e) {
    if (isNetworkError(e)) return { ok: false, error: tp.lib.offline };
    return { ok: false, error: e instanceof ApiError ? serverText(e.body?.message_pt ?? e.message, tp.lib.opFailed) : tp.lib.opFailed };
  }
}

/** `issue.set {issue, field, value}` (null unsets). */
export function setIssueField(vaultID: string, issue: string, field: IssueField, value: unknown, onUndone?: () => void): Promise<IssueWrite> {
  return run(vaultID, [{ op: 'issue.set', args: { issue, field, value } }], fmt(tp.lib.fieldUpdated, { field: fieldName(field) }), onUndone);
}

/** `issue.create` with its card at `board` / `lane` / `index`. */
export function createIssueAt(
  vaultID: string,
  a: { project: string; title: string; board: string; lane: string; index?: number },
  onUndone?: () => void,
): Promise<IssueWrite> {
  const args: Record<string, unknown> = { project: a.project.replace(/\/?project\.md$/, ''), title: a.title.trim(), board: a.board, lane: a.lane };
  if (a.index != null) args.index = a.index;
  return run(vaultID, [{ op: 'issue.create', args }], tp.lib.issueCreated, onUndone);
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
  return run(vaultID, [{ op: 'issue.move', args }], fmt(tp.lib.movedTo, { lane: a.toLane }), onUndone);
}

/** Batch "Converter cartões em issues": one changeset of card.promote. */
export function promoteCards(vaultID: string, board: string, cards: Record<string, unknown>[], onUndone?: () => void): Promise<IssueWrite> {
  const calls: OpCallWire[] = cards.map((card) => ({ op: 'card.promote', args: { board, card } }));
  return run(vaultID, calls, plural(tp.lib.cardsPromoted, cards.length), onUndone);
}
