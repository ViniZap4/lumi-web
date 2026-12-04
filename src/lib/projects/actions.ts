// Vim verbs on the project tabs (projects v2 §3, keymap `project`):
//
//   x   toggle done: an issue closes / reopens (issue.set status → the
//       workflow's last / first lane, so its card follows), a plain card
//       toggles (card.toggle), a milestone / epic is concluído / aberto
//   dd  archive (after an inline y/n): issue / milestone / epic get the
//       closing status `arquivado`, a plain card card.archive
//   u   undo the last project change (its changeset is reverted): x / dd,
//       and the tabs' own writes (roadmap date moves, issue cell edits,
//       sprint plans and closes) reported through ProjectStore.wrote
//   .   repeat the last change: x / dd on the item under the cursor, or
//       the tab's own verb at its cursor (a date move, the same cell value)
//
// Every write is ONE op through the executor = one changeset. Each tab
// marks its rows with data attributes (itemOf reads them), so the verbs
// live here once instead of in six views.

import { ops, isNetworkError } from '../api.ts';
import { ApiError } from '../types.ts';
import { offerUndo, undoChangeset } from '../headless-undo.ts';
import { notes } from '../notes.svelte.ts';
import { loadNote } from '../note-content.ts';
import type { OpCallWire } from '../ops-wire.ts';
import type { NoteSummary } from '../types.ts';
import type { ProjectRepeat } from './store.svelte.ts';

export type ItemKind = 'issue' | 'card' | 'milestone' | 'epic';

export interface ProjectItem {
  kind: ItemKind;
  /** The note (issue, milestone, epic). */
  path?: string;
  /** A plain card: its board and address. */
  board?: string;
  addr?: Record<string, unknown>;
  done: boolean;
  label: string;
}

/** The item a row element stands for (`data-item`, `data-path`, …). */
export function itemOf(el: Element | null | undefined): ProjectItem | null {
  const row = el?.closest<HTMLElement>('[data-item]');
  const d = row?.dataset;
  if (!d?.item || !['issue', 'card', 'milestone', 'epic'].includes(d.item)) return null;
  let addr: Record<string, unknown> | undefined;
  try {
    addr = d.addr ? (JSON.parse(d.addr) as Record<string, unknown>) : undefined;
  } catch {
    addr = undefined;
  }
  return { kind: d.item as ItemKind, path: d.path || undefined, board: d.board || undefined, addr, done: d.done === 'true', label: d.label || d.path?.split('/').pop()?.replace(/\.md$/, '') || 'item' };
}

/** Workflow statuses (project.md `workflow`, else the defaults). */
export function workflowStatuses(fm: Record<string, unknown> | null | undefined): { open: string; close: string } {
  const w = Array.isArray(fm?.workflow) ? (fm!.workflow as unknown[]).map(String).filter(Boolean) : [];
  return { open: w[0] ?? 'A fazer', close: w.length > 1 ? w[w.length - 1] : 'Feito' };
}

export type Verb = 'toggle' | 'archive';

/** The op a verb runs on an item (pure; null = not applicable). */
export function planVerb(verb: Verb, it: ProjectItem, st: { open: string; close: string }, idOf: (path: string) => string | null): OpCallWire | null {
  if (it.kind === 'issue' && it.path) {
    const value = verb === 'archive' ? 'arquivado' : it.done ? st.open : st.close;
    return { op: 'issue.set', args: { issue: it.path, field: 'status', value } };
  }
  if (it.kind === 'card' && it.board && it.addr) {
    const id = idOf(it.board);
    if (!id) return null;
    return verb === 'archive' ? { op: 'card.archive', note: id, args: { card: it.addr } } : { op: 'card.toggle', note: id, args: { card: it.addr, checked: !it.done } };
  }
  if ((it.kind === 'milestone' || it.kind === 'epic') && it.path) {
    const id = idOf(it.path);
    if (!id) return null;
    const status = verb === 'archive' ? 'arquivado' : it.done ? 'aberto' : 'concluído';
    return { op: 'note.meta.set', note: id, args: { set: { status } } };
  }
  return null;
}

export class ProjectActions {
  private undoStack: string[] = [];
  private lastVerb: Verb | null = null;
  /** A tab's own last change (wins over lastVerb while it is newer). */
  private lastTab: ProjectRepeat | null = null;
  private st: { open: string; close: string } | null = null;

  constructor(
    readonly vaultID: string,
    readonly projectPath: string,
    private readonly changed: () => void,
    /** The book's notes (a cross-book pane's own list, SPEC-PARTE2 §3.1). */
    private readonly list: () => readonly NoteSummary[] = () => notes.list,
  ) {}

  private async statuses(): Promise<{ open: string; close: string }> {
    if (this.st) return this.st;
    const id = this.list().find((n) => n.path === this.projectPath)?.id;
    let fm: Record<string, unknown> | null = null;
    if (id) {
      try {
        fm = ((await loadNote(this.vaultID, id)).content.frontmatter as Record<string, unknown> | null) ?? null;
      } catch {
        fm = null;
      }
    }
    return (this.st = workflowStatuses(fm));
  }

  /** x / dd on an item; null = done, else the pt-BR error. */
  async run(verb: Verb, it: ProjectItem): Promise<string | null> {
    const call = planVerb(verb, it, await this.statuses(), (p) => this.list().find((n) => n.path === p)?.id ?? null);
    if (!call) return 'Nada a fazer neste item.';
    try {
      const r = await ops(this.vaultID, [call]);
      const bad = r.results.find((x) => !x?.ok);
      if (bad) return bad.error?.message_pt ?? 'A operação falhou.';
      this.lastVerb = verb;
      this.lastTab = null;
      if (r.changeset_id) this.undoStack.push(r.changeset_id);
      const what = verb === 'archive' ? 'arquivado' : it.done ? 'reaberto' : 'concluído';
      offerUndo(this.vaultID, r.changeset_id, `${it.label}: ${what} (u desfaz).`, () => this.changed());
      this.changed();
      return null;
    } catch (e) {
      if (isNetworkError(e)) return 'Sem conexão: tente de novo.';
      return e instanceof ApiError ? (e.body?.message_pt ?? e.message) : 'A operação falhou.';
    }
  }

  /** Record a changeset written elsewhere in the view (field edits,
   *  moves); `repeat` is the tab's verb for `.` (null: not repeatable). */
  record(changeset: string | undefined, repeat: ProjectRepeat | null = null): void {
    if (changeset) this.undoStack.push(changeset);
    this.lastTab = repeat;
    if (!repeat) this.lastVerb = null;
  }

  /** `.`: the last change again — a tab's own verb at its cursor (on
   *  that tab only), else the last x / dd on `it`. */
  async repeat(it: ProjectItem | null, tab: string): Promise<string | null> {
    if (this.lastTab) {
      if (this.lastTab.tab !== tab || (await this.lastTab.run()) === false) return 'Nada para repetir nesta aba.';
      return null;
    }
    if (!this.lastVerb) return 'Nada para repetir.';
    if (!it) return 'Nenhum item sob o cursor.';
    return this.run(this.lastVerb, it);
  }

  /** `u`: revert the last project change. */
  async undo(): Promise<string | null> {
    const cs = this.undoStack.pop();
    if (!cs) return 'Nada para desfazer.';
    const ok = await undoChangeset(this.vaultID, cs, () => this.changed());
    return ok ? null : 'Não foi possível desfazer.';
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }
}
