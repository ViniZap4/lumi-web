// Kanban edit planner: board operations → minimal ranged text edits.
//
// Since lumi-ops/1 (SPEC-OPS §11) this is a thin adapter: a view
// operation becomes a registry op (`card.move`, `lane.rename`, …) and
// the shared planner (lib/ops, the port of lumi-spec go/ops) plans it,
// so the board, the executor, the TUI and the Mac write the same bytes.
// The view addresses cards by live position (lane index, card index):
// the adapter turns that into a card address pinned to the card's
// offset (`at`, a live-client extension of §5.1), and a lane into
// {title, i}. A failed plan (empty text, stale target) yields no edits.
//
// The caller applies the edits right to left in ONE transaction
// (LiveText.apply, origin `lumi:op`), so a move is a delete plus an
// insert in the same Yjs transaction and one undo step.

import type { KanbanBoard } from './kanban.ts';
import type { TextEdit } from '../text-diff.ts';
import { runOp } from '../ops/run.ts';
import { parseKanban as parseOpsBoard } from '../ops/kanban.ts';
import { addrOf } from '../ops/board.ts';
import type { Ctx } from '../ops/core.ts';

export type KanbanOp =
  | { type: 'addCard'; lane: number; index: number; text: string; checked?: boolean }
  | { type: 'editCard'; lane: number; card: number; text: string }
  | { type: 'toggleCard'; lane: number; card: number }
  /** `card.setStatus` (SPEC-PROJECTS §2.4): a click cycles, the picker sets. */
  | { type: 'setCardStatus'; lane: number; card: number; change: { cycle?: boolean; symbol?: string; modifier?: string } }
  | { type: 'deleteCard'; lane: number; card: number }
  /** `card.setMeta` (SPEC-OPS §5.4): null unsets a field. */
  | { type: 'setMeta'; lane: number; card: number; set?: Partial<Record<'due' | 'time' | 'priority' | 'est', string | number | null>>; tags?: { add?: string[]; remove?: string[] }; assignees?: { add?: string[]; remove?: string[] } }
  | { type: 'archiveCard'; lane: number; card: number }
  /** `date.set` (SPEC-DATES §3.1): due, time, remind, recurrence…; null clears. */
  | { type: 'setDate'; lane: number; card: number; field: string; value: string | null }
  /** `toIndex` counts positions in the target lane with the card removed. */
  | { type: 'moveCard'; lane: number; card: number; toLane: number; toIndex: number }
  | { type: 'addLane'; index: number; title: string }
  | { type: 'renameLane'; lane: number; title: string }
  | { type: 'deleteLane'; lane: number }
  /** `toIndex` counts positions with the lane removed. */
  | { type: 'moveLane'; lane: number; toIndex: number }
  /** `board.settings.set`: one allow-listed key of the `%% kanban:settings` block. */
  | { type: 'setSetting'; key: 'show-checkboxes'; value: boolean };

/** A registry op call. */
export interface KanbanOpCall {
  op: string;
  args: Record<string, unknown>;
}

/** The registry op for a view operation on `text`, or null when its
 *  lane/card does not exist. */
export function kanbanOpCall(text: string, op: KanbanOp): KanbanOpCall | null {
  const b = parseOpsBoard(text);
  const laneRef = (i: number) => {
    const l = b.lanes[i];
    return l ? { title: l.title, i: l.index } : null;
  };
  const cardRef = (lane: number, card: number) => {
    const c = b.lanes[lane]?.cards[card];
    return c ? { ...addrOf(b, c), at: c.start } : null;
  };
  switch (op.type) {
    case 'addCard': {
      const lane = laneRef(op.lane);
      return lane ? { op: 'card.add', args: { lane, text: op.text, index: op.index, ...(op.checked ? { checked: true } : {}) } } : null;
    }
    case 'editCard': {
      const card = cardRef(op.lane, op.card);
      return card ? { op: 'card.edit', args: { card, text: op.text } } : null;
    }
    case 'toggleCard': {
      const card = cardRef(op.lane, op.card);
      return card ? { op: 'card.toggle', args: { card } } : null;
    }
    case 'setCardStatus': {
      const card = cardRef(op.lane, op.card);
      return card ? { op: 'card.setStatus', args: { card, ...op.change } } : null;
    }
    case 'deleteCard': {
      const card = cardRef(op.lane, op.card);
      return card ? { op: 'card.delete', args: { card } } : null;
    }
    case 'setMeta': {
      const card = cardRef(op.lane, op.card);
      if (!card) return null;
      const args: Record<string, unknown> = { card };
      if (op.set && Object.keys(op.set).length) args.set = op.set;
      if (op.tags) args.tags = op.tags;
      if (op.assignees) args.assignees = op.assignees;
      return { op: 'card.setMeta', args };
    }
    case 'setDate': {
      const card = cardRef(op.lane, op.card);
      return card ? { op: 'date.set', args: { target: card, field: op.field, value: op.value } } : null;
    }
    case 'archiveCard': {
      const card = cardRef(op.lane, op.card);
      return card ? { op: 'card.archive', args: { card } } : null;
    }
    case 'moveCard': {
      const card = cardRef(op.lane, op.card);
      const to = laneRef(op.toLane);
      return card && to ? { op: 'card.move', args: { card, to_lane: to, to_index: op.toIndex } } : null;
    }
    case 'addLane':
      return { op: 'lane.add', args: { title: op.title, index: op.index } };
    case 'renameLane': {
      const lane = laneRef(op.lane);
      return lane ? { op: 'lane.rename', args: { lane, title: op.title } } : null;
    }
    case 'deleteLane': {
      const lane = laneRef(op.lane);
      return lane ? { op: 'lane.delete', args: { lane } } : null;
    }
    case 'moveLane': {
      const lane = laneRef(op.lane);
      return lane ? { op: 'lane.move', args: { lane, to_index: op.toIndex } } : null;
    }
    case 'setSetting':
      return { op: 'board.settings.set', args: { key: op.key, value: op.value } };
  }
}

/** The planner's edits for `op` on the board's text ([] when the op does
 *  not apply). `ctx` carries the note's frontmatter (sprint stamps). */
export function planKanban(board: KanbanBoard, op: KanbanOp, ctx: Ctx = {}): TextEdit[] {
  const call = kanbanOpCall(board.text, op);
  if (!call) return [];
  const r = runOp(call.op, board.text, call.args, { kind: 'board', ...ctx });
  return r.ok ? r.out.edits : [];
}
