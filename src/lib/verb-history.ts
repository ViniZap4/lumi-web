// `u` and `.` for pane views whose verbs write through the executor or
// a live session (SPEC-KEYMAP `history.undo` / `history.repeat`): the
// calendar, the agenda, Início, the project tabs.
//
// Every successful write records how to undo it (a changeset revert, or
// the live session's own undo step while it is still the top one) and,
// when it is a repeatable verb, how to run it again on another target.
// `u` pops the newest undo; `.` runs the last verb on the target under
// the cursor now. A write that cannot be repeated (a create, a plan)
// clears `.` (vim: any change replaces the dot register).

import tS from './i18n/catalog/shell.ts';

/** Reverts one write; false = nothing was undone (the toast says why). */
export type UndoFn = () => Promise<boolean> | boolean;

export class VerbHistory<T> {
  private stack: UndoFn[] = [];
  private again: ((target: T) => unknown) | null = null;
  /** At most this many undo steps are kept. */
  constructor(private readonly max = 50) {}

  /** A write happened: `undo` reverts it (none = not undoable), `repeat`
   *  runs the same verb on another target (none = `.` has nothing). */
  record(undo: UndoFn | null | undefined, repeat?: ((target: T) => unknown) | null): void {
    if (undo) {
      this.stack.push(undo);
      if (this.stack.length > this.max) this.stack.shift();
    }
    this.again = repeat ?? null;
  }

  get canUndo(): boolean {
    return this.stack.length > 0;
  }

  get canRepeat(): boolean {
    return this.again != null;
  }

  /** `u`: the reason when there is nothing to undo (in the active
   *  language). An undo that fails says so itself. */
  async undo(): Promise<string | null> {
    const f = this.stack.pop();
    if (!f) return tS.history.nothingToUndo;
    await f();
    return null;
  }

  /** `.` on `target`: null when it ran, else the reason (in the active language). */
  repeat(target: T | null | undefined): string | null {
    if (!this.again) return tS.history.nothingToRepeat;
    if (target == null) return tS.history.noItemUnderCursor;
    void this.again(target);
    return null;
  }

  clear(): void {
    this.stack = [];
    this.again = null;
  }
}
