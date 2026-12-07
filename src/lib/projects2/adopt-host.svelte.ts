// Where "Transformar em issue" / "Transformar em nota" are asked for (the
// palette, the explorer and reader menus, the project view): one request at
// a time, answered by the lazy AdoptDialog the book shell mounts. Tiny on
// purpose: the shell imports it, the dialog and the ops stay in the lazy
// chunk.

export interface AdoptRequest {
  vaultID: string;
  /** The note to turn into an issue, or the issue to turn back. */
  notePath: string;
  noteID?: string;
  /** The project the note joins (the project view); otherwise the dialog asks. */
  project?: string;
  /** Force the way: an issue's header always releases. */
  mode?: 'adopt' | 'release';
  /** Runs after a write (the opener reloads its rows). */
  ondone?: () => void;
}

class AdoptHost {
  req = $state.raw<AdoptRequest | null>(null);
  open(r: AdoptRequest): void {
    this.req = r;
  }
  close(): void {
    this.req = null;
  }
}

export const adoptHost = new AdoptHost();
