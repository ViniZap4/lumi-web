// The project view state a pane history entry carries (SPEC-NAVEGACAO-
// PROJETOS §5): filter (the lens is filter text), grouping and cursor
// issue; the view itself is the entry's tab. The view reports changes (the
// history updates its current entry, never pushes); a history restore
// stashes the entry's state for the view that mounts. The panel is never
// part of it.

export interface ProjectPaneState {
  filter?: string;
  /** The lens is filter text on the web; kept when a client sets it apart. */
  lens?: string;
  group?: string;
  cursor?: string | null;
  /** The viewed cycle's path (Ciclo, N3). */
  cycle?: string;
}

type Sink = (el: Element, note: string, s: ProjectPaneState) => void;

let sink: Sink | null = null;
/** One restore at a time; it expires if no view takes it (a v1 sheet, a
 *  failed open), so it never leaks into a later fresh open. */
let stash: { note: string; s: ProjectPaneState; at: number } | null = null;
const STASH_MS = 5000;

export const projectPane = {
  /** The pane history listens (views/vault/nav.svelte.ts). */
  connect(fn: Sink | null): void {
    sink = fn;
  },
  report(el: Element, note: string, s: ProjectPaneState): void {
    sink?.(el, note, s);
  },
  /** A restore: the state the next view of `note` starts from (or none). */
  stash(note: string, s: ProjectPaneState | null, now = Date.now()): void {
    stash = s ? { note, s, at: now } : null;
  },
  take(note: string, now = Date.now()): ProjectPaneState | null {
    const x = stash;
    if (x?.note !== note) return null;
    stash = null;
    return now - x.at < STASH_MS ? x.s : null;
  },
};

/** The view's reports, coalesced (typing in the filter is one update) and
 *  flushed at once before the view navigates or goes away, so an issue
 *  opened right after a move is pushed after its cursor landed. */
export function reporter(send: (s: ProjectPaneState) => void, ms = 150): { schedule(s: ProjectPaneState): void; flush(): void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let next: ProjectPaneState | null = null;
  const flush = (): void => {
    clearTimeout(timer);
    const s = next;
    next = null;
    if (s) send(s);
  };
  return {
    schedule(s) {
      next = s;
      clearTimeout(timer);
      timer = setTimeout(flush, ms);
    },
    flush,
  };
}
