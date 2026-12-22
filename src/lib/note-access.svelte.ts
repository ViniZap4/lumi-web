// Notes a folder rule took away from this user (SPEC-ENTERPRISE §8.8).
//
// After `vault.updated{fields:["folders"]}` the book resyncs from the full
// list; a note that was there and is no longer is hidden (the server never
// says which, and a hidden note answers like a missing one). Panes showing
// such a note drop its text and say "Você não tem mais acesso a esta nota."
// (the same state as a `4410 access_lost` close), never a title, never a
// conflict copy. Tiny and eager-safe: no Yjs, no DOM.

const key = (vault: string, id: string) => `${vault}\u0000${id}`;

class NoteAccess {
  /** Bumped on every change: readers re-render. */
  rev = $state(0);
  private lost = new Set<string>();
  /** Folder resyncs in progress, one token each: a second rule change may
   *  start before the first resync ends. */
  private resyncs = new Map<symbol, string>();
  /** Books whose rules changed and no list has landed since: the next one
   *  is read under the rule, whoever asked for it. */
  private owed = new Set<string>();

  /** A folder resync of `vault` starts. Only the function returned ends it. */
  beginResync(vault: string): () => void {
    const token = Symbol(vault);
    this.resyncs.set(token, vault);
    this.owed.add(vault);
    return () => void this.resyncs.delete(token);
  }

  owe(vault: string): void {
    this.owed.add(vault);
  }

  /** A list of `vault` landed: did it still owe a rule change? */
  takeOwed(vault: string): boolean {
    return this.owed.delete(vault);
  }

  /** The book's folder rules are being resynced right now. */
  resyncing(vault: string): boolean {
    return [...this.resyncs.values()].includes(vault);
  }

  /** The open note left the list during the resync: the shell says why
   *  once the reason is known (`lost` = hidden, else deleted). */
  openGone: { vault: string; id: string; announce: (lost: boolean) => void } | null = null;

  /** A folder resync of `vault` ended: `before` were listed, `after` are;
   *  `deleted` were really deleted (a `deleted` tombstone): not "sem acesso". */
  settle(vault: string, before: Iterable<string>, after: Iterable<string>, deleted: ReadonlySet<string> = new Set()): void {
    const now = new Set(after);
    let changed = false;
    const og = this.openGone?.vault === vault ? this.openGone : null;
    this.openGone = null;
    if (og) og.announce(!deleted.has(og.id) && !now.has(og.id));
    for (const id of before) {
      if (now.has(id) || deleted.has(id) || this.lost.has(key(vault, id))) continue;
      this.lost.add(key(vault, id));
      changed = true;
    }
    // A rule that widens again: the note is back (moved out keeps its id).
    for (const id of now) if (this.lost.delete(key(vault, id))) changed = true;
    if (changed) this.rev++;
  }

  isLost(vault: string | null | undefined, id: string | null | undefined): boolean {
    void this.rev;
    return !!vault && !!id && this.lost.has(key(vault, id));
  }

  forget(vault?: string): void {
    if (vault) this.owed.delete(vault);
    else this.owed.clear();
    if (!vault) this.lost.clear();
    else for (const k of [...this.lost]) if (k.startsWith(vault + '\u0000')) this.lost.delete(k);
    this.rev++;
  }
}

export const noteAccess = new NoteAccess();
