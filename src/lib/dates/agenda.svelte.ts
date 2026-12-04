// The book's agenda for the web (SPEC-DATES §3.2, §7.3): `agenda.read`
// through the operations executor (bound books; the server serves it
// from its index), and every write as an op: a live session holding the
// note plans locally and applies in one `lumi:op` transaction (undo in
// that pane); otherwise the executor writes a changeset and the toast
// offers "Desfazer". Lazy chunk: the agenda, calendar and reminders
// load it on first use.

import { ops as opsCall, isNetworkError } from '../api.ts';
import { ApiError } from '../types.ts';
import { books } from '../books.svelte.ts';
import { offerUndo, undoChangeset } from '../headless-undo.ts';
import type { UndoFn } from '../verb-history.ts';
import type { AgendaItem, AgendaResult } from '../ops/dates-ops.ts';
import { addDays, todayLocal } from './when.ts';

export type { AgendaItem, AgendaResult };

export interface AgendaArgs {
  from: string;
  to: string;
  include?: string[];
  done?: boolean;
  overdue?: boolean;
  undated?: boolean;
  limit?: number;
}

/** Reads the agenda of a book. Throws an ApiError / network error. */
export async function readAgenda(vaultID: string, args: AgendaArgs, signal?: AbortSignal): Promise<AgendaResult> {
  const r = await opsCall(vaultID, [{ op: 'agenda.read', args }], { signal });
  const res = r.results[0];
  if (!res?.ok) throw new ApiError(422, { error: res?.error?.code ?? 'internal', message_pt: res?.error?.message_pt ?? 'Não foi possível ler a agenda.' } as never);
  return res.result as AgendaResult;
}

/** The note a task or card stands for (a promoted item, SPEC-DATES §3.2):
 *  the server's linked_note_id, else linked_note looked up by path in
 *  `list` (the open book's notes). null when the item links no note. */
export function linkedNoteID(it: AgendaItem, list?: readonly { id: string; path: string }[]): string | null {
  if (!it.linked_note) return null;
  return it.linked_note_id || list?.find((n) => n.path === it.linked_note)?.id || null;
}

/** A user-facing message for a failed read. */
export function agendaError(e: unknown): string {
  if (isNetworkError(e)) return 'Sem conexão: a agenda precisa do servidor.';
  if (e instanceof ApiError) {
    if (e.status === 404 || e.status === 501) return 'Este servidor ainda não tem a agenda (lumi-ops 1.2).';
    if (e.body?.message_pt) return e.body.message_pt;
  }
  return 'Não foi possível ler a agenda.';
}

/** A reactive agenda window for one book: load(), reload on demand. */
export class AgendaStore {
  items = $state.raw<AgendaItem[]>([]);
  today = $state(todayLocal());
  loading = $state(false);
  error = $state<string | null>(null);
  truncated = $state(false);
  private seq = 0;
  private ctl: AbortController | null = null;

  constructor(
    readonly vaultID: string,
    public args: () => AgendaArgs,
  ) {}

  async load(): Promise<void> {
    const seq = ++this.seq;
    this.ctl?.abort();
    const ctl = new AbortController();
    this.ctl = ctl;
    this.loading = true;
    try {
      const r = await readAgenda(this.vaultID, this.args(), ctl.signal);
      if (seq !== this.seq) return;
      this.items = r.items ?? [];
      this.today = r.today || todayLocal();
      this.truncated = !!r.truncated;
      this.error = null;
    } catch (e) {
      if (seq !== this.seq || (e as Error)?.name === 'AbortError') return;
      this.error = agendaError(e);
    } finally {
      if (seq === this.seq) this.loading = false;
    }
  }

  /** Optimistic local patch (the next load replaces it). */
  patch(it: AgendaItem, p: Partial<AgendaItem>): void {
    this.items = this.items.map((x) => (x === it ? { ...x, ...p } : x));
  }

  destroy(): void {
    this.ctl?.abort();
  }
}

// ---- writes -------------------------------------------------------------------------

/** `undo` reverts the write (`u` in the calendar, the agenda, Início):
 *  the changeset, or the live session's undo step while it is the top one. */
export type WriteResult = { ok: true; undo?: UndoFn } | { ok: false; error: string };

/** Undo of a write applied to a live session: only while it is still the
 *  session's newest undo step (else the user has edited since). */
function liveUndo(s: { undoManager: { undoStack: unknown[]; undo(): unknown }; isDestroyed: boolean }): UndoFn {
  const item = s.undoManager.undoStack[s.undoManager.undoStack.length - 1];
  return async () => {
    const st = s.undoManager.undoStack;
    if (s.isDestroyed || !item || st[st.length - 1] !== item) {
      const { toasts } = await import('../toasts.svelte.ts');
      toasts.push('A nota mudou desde então: desfaça no editor.', 'warn');
      return false;
    }
    s.undoManager.undo();
    return true;
  };
}

/** The note kind the planners need for an item. */
function kindOf(it: AgendaItem): string {
  return it.kind === 'card' ? 'board' : it.kind === 'canvas' ? 'canvas' : 'markdown';
}

/** `date.set`'s target for an item. */
export function dateTarget(it: AgendaItem): Record<string, unknown> {
  if (it.kind === 'note' || it.kind === 'daily') return { note: true };
  return { ...(it.addr ?? {}) };
}

/** Plans `op` on a live session of the note when this tab holds one
 *  (one `lumi:op` transaction, undoable there); else null. */
async function viaLive(vaultID: string, it: AgendaItem, op: string, args: Record<string, unknown>): Promise<WriteResult | null> {
  if (!it.note_id || (args.target as { note?: boolean } | undefined)?.note) return null;
  const boot = await import('../editor-boot.ts');
  const live = boot.editorPool.peek(vaultID, it.note_id);
  if (!live || !live.editable || live.isDestroyed) return null;
  const { runOp } = await import('../ops/run.ts');
  const r = runOp(op, live.ytext.toString(), args, { kind: kindOf(it), today: todayLocal() });
  if (!r.ok) return { ok: false, error: r.error.message_pt };
  boot.applyAsOp(live, r.out.edits);
  return { ok: true, undo: liveUndo(live) };
}

/** Runs one op on an agenda item's note (live session or executor). */
export async function runItemOp(vaultID: string, it: AgendaItem, op: string, args: Record<string, unknown>, undoText: string, onUndone?: () => void): Promise<WriteResult> {
  if (books.isReadOnly(vaultID)) return { ok: false, error: 'Somente leitura: você não pode alterar este livro.' };
  if (!it.note_id) return { ok: false, error: 'Nota não encontrada.' };
  const live = await viaLive(vaultID, it, op, args);
  if (live) return live;
  try {
    const r = await opsCall(vaultID, [{ op, note: it.note_id, args }]);
    const res = r.results[0];
    if (!res?.ok) return { ok: false, error: res?.error?.message_pt ?? 'A operação falhou.' };
    offerUndo(vaultID, r.changeset_id, undoText, onUndone);
    const cs = r.changeset_id;
    return { ok: true, undo: cs ? () => undoChangeset(vaultID, cs, onUndone) : undefined };
  } catch (e) {
    if (isNetworkError(e)) return { ok: false, error: 'Sem conexão: tente de novo.' };
    return { ok: false, error: e instanceof ApiError ? (e.body?.message_pt ?? e.message) : 'A operação falhou.' };
  }
}

/** Conclude / reopen an item (task.toggle, card.toggle; a note's status). */
export function toggleItem(vaultID: string, it: AgendaItem, onUndone?: () => void): Promise<WriteResult> {
  const checked = !it.done;
  const text = checked ? 'Concluído.' : 'Reaberto.';
  switch (it.kind) {
    case 'task':
      return runItemOp(vaultID, it, 'task.toggle', { task: it.addr, checked }, text, onUndone);
    case 'card':
      return runItemOp(vaultID, it, 'card.toggle', { card: it.addr, checked }, text, onUndone);
    case 'note':
      return runItemOp(vaultID, it, 'note.meta.set', checked ? { set: { status: 'done' } } : { unset: ['status'] }, text, onUndone);
    default:
      return Promise.resolve({ ok: false, error: 'Este item não tem caixa de seleção.' });
  }
}

/** Reschedule an item to `date` (keeps its time; date.set due, or the
 *  field it is filed under). */
export function rescheduleItem(vaultID: string, it: AgendaItem, date: string | null, onUndone?: () => void): Promise<WriteResult> {
  if (it.kind === 'daily') return Promise.resolve({ ok: false, error: 'A nota diária fica no dia dela.' });
  let field = 'due';
  if (!it.due) {
    if (it.scheduled) field = 'scheduled';
    else if (it.start) field = 'start';
    else if (it.kind === 'note' && it.date && !it.remind) field = 'date';
    else if (it.remind && !it.due && date) return setRemind(vaultID, it, date + (it.remind.length >= 16 ? it.remind.slice(10) : ''), onUndone);
  }
  let value: string | null = date;
  // A note's datetime keeps its time.
  if (date && it.kind === 'note' && it.time && field === 'due') value = `${date}T${it.time}`;
  return runItemOp(vaultID, it, 'date.set', { target: dateTarget(it), field, value }, date ? `Reagendado para ${date.split('-').reverse().join('/')}.` : 'Data removida.', onUndone);
}

/** Sets an item's time (card `@@{}`, a task's reminder time). */
export function setTime(vaultID: string, it: AgendaItem, time: string | null): Promise<WriteResult> {
  return runItemOp(vaultID, it, 'date.set', { target: dateTarget(it), field: 'time', value: time }, time ? `Horário: ${time}.` : 'Horário removido.');
}

/** Sets (or clears) an item's reminder `YYYY-MM-DD[ HH:MM]`. */
export function setRemind(vaultID: string, it: AgendaItem, remind: string | null, onUndone?: () => void): Promise<WriteResult> {
  return runItemOp(vaultID, it, 'date.set', { target: dateTarget(it), field: 'remind', value: remind }, remind ? 'Lembrete ajustado.' : 'Lembrete removido.', onUndone);
}

// ---- daily notes ----------------------------------------------------------------------

/** `daily.open` (create on demand). Returns the note id to open. */
export async function openDaily(vaultID: string, date: string): Promise<{ id: string; created: boolean } | { error: string }> {
  try {
    const r = await opsCall(vaultID, [{ op: 'daily.open', args: { date } }]);
    const res = r.results[0];
    if (!res?.ok) return { error: res?.error?.message_pt ?? 'Não foi possível abrir a nota do dia.' };
    const out = res.result as { path: string; created: boolean };
    const step = res.steps?.find((s) => s.note === out.path || s.create);
    if (step?.id) return { id: step.id, created: out.created };
    // Existing note: find it by path in the book's list.
    const { notes } = await import('../notes.svelte.ts');
    if (out.created) await notes.refresh();
    let n = notes.list.find((x) => x.path === out.path);
    if (!n) {
      await notes.refresh();
      n = notes.list.find((x) => x.path === out.path);
    }
    return n ? { id: n.id, created: out.created } : { error: `Nota do dia não encontrada (${out.path}).` };
  } catch (e) {
    if (books.isReadOnly(vaultID)) return { error: 'Somente leitura: este livro não aceita novas notas.' };
    return { error: e instanceof ApiError ? (e.body?.message_pt ?? e.message) : 'Não foi possível abrir a nota do dia.' };
  }
}

/** The default agenda window: 30 days back (overdue), 60 ahead. */
export function defaultWindow(today = todayLocal()): AgendaArgs {
  return { from: today, to: addDays(today, 60), overdue: true, undated: true };
}

/** The task line quick add writes (pure): `title 📅 date`, plus the
 *  reminder form for a time (`(@date HH:MM)`, SPEC-DATES §2). */
export function quickTaskText(title: string, date: string, time?: string | null): string {
  const t = title.trim().replace(/\s+/g, ' ');
  return `${t} 📅 ${date}${time ? ` (@${date} ${time})` : ''}`;
}

/** Calendar quick add: a task in the day's daily note (created on
 *  demand), dated (and timed) — one `task.add` through the executor. */
export async function quickAdd(vaultID: string, date: string, title: string, time?: string | null, onUndone?: () => void): Promise<WriteResult> {
  if (books.isReadOnly(vaultID)) return { ok: false, error: 'Somente leitura: você não pode alterar este livro.' };
  if (!title.trim()) return { ok: false, error: 'Escreva um título.' };
  const d = await openDaily(vaultID, date);
  if ('error' in d) return { ok: false, error: d.error };
  try {
    const r = await opsCall(vaultID, [{ op: 'task.add', note: d.id, args: { text: quickTaskText(title, date, time) } }]);
    const res = r.results[0];
    if (!res?.ok) return { ok: false, error: res?.error?.message_pt ?? 'Não foi possível criar a tarefa.' };
    offerUndo(vaultID, r.changeset_id, 'Tarefa criada.', onUndone);
    const cs = r.changeset_id;
    return { ok: true, undo: cs ? () => undoChangeset(vaultID, cs, onUndone) : undefined };
  } catch (e) {
    if (isNetworkError(e)) return { ok: false, error: 'Sem conexão: tente de novo.' };
    return { ok: false, error: e instanceof ApiError ? (e.body?.message_pt ?? e.message) : 'Não foi possível criar a tarefa.' };
  }
}
