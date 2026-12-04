// Note lists of OTHER books, for cross-book panes (SPEC-PARTE2 §3.1).
//
// The open book's list lives in `notes` (notes.svelte.ts). A pane that
// holds a note of another book the user can open resolves its links,
// title, path and transclusions against that book's own list, loaded
// here on demand and kept while a pane needs it. Read-only summaries:
// no content, no selection. Refreshed when the account feed reports a
// change in that book (remoteActivity), throttled.

import * as api from './api.ts';
import { notes, PAGE_SIZE } from './notes.svelte.ts';
import type { NoteSummary } from './types.ts';

const MAX_PAGES = 100;

export interface ForeignList {
  list: NoteSummary[];
  loading: boolean;
  error: string | null;
  /** A full list arrived at least once. */
  loaded: boolean;
}

const EMPTY: ForeignList = { list: [], loading: false, error: null, loaded: false };

export class ForeignNotes {
  private lists = $state.raw<Record<string, ForeignList>>({});
  private inflight = new Map<string, Promise<void>>();

  constructor(private readonly fetchPage: typeof api.listNotes = (v, o) => api.listNotes(v, o)) {}

  /** The list of `vault` (reactive). The open book reads `notes.list`. */
  get(vault: string | null | undefined): ForeignList {
    if (!vault) return EMPTY;
    if (vault === notes.vaultID) return { list: notes.list, loading: notes.loadingList, error: notes.listError, loaded: !notes.loadingList };
    return this.lists[vault] ?? EMPTY;
  }

  list(vault: string | null | undefined): NoteSummary[] {
    return this.get(vault).list;
  }

  /** Load `vault`'s list unless it is already loaded (or loading). */
  ensure(vault: string): Promise<void> {
    if (vault === notes.vaultID) return Promise.resolve();
    const cur = this.lists[vault];
    if (cur?.loaded) return Promise.resolve();
    return this.refresh(vault);
  }

  /** Fetch `vault`'s whole list again (one request in flight per book). */
  refresh(vault: string): Promise<void> {
    const running = this.inflight.get(vault);
    if (running) return running;
    const prev = this.lists[vault] ?? EMPTY;
    this.set(vault, { ...prev, loading: true, error: null });
    const p = (async () => {
      try {
        const out: NoteSummary[] = [];
        for (let page = 0; page < MAX_PAGES; page++) {
          const r = await this.fetchPage(vault, { limit: PAGE_SIZE, offset: page * PAGE_SIZE });
          out.push(...r.notes);
          if (r.notes.length < PAGE_SIZE) break;
        }
        const seen = new Set<string>();
        const list = out.filter((n) => (seen.has(n.id) ? false : (seen.add(n.id), true)));
        this.set(vault, { list, loading: false, error: null, loaded: true });
      } catch (e) {
        // Offline / gone: keep what we had (the pane still shows its note).
        this.set(vault, { ...(this.lists[vault] ?? EMPTY), loading: false, error: e instanceof Error ? e.message : String(e) });
      } finally {
        this.inflight.delete(vault);
      }
    })();
    this.inflight.set(vault, p);
    return p;
  }

  /** Forget every book not in `keep` (no pane needs it any more). */
  retain(keep: Iterable<string>): void {
    const k = new Set(keep);
    const next: Record<string, ForeignList> = {};
    let changed = false;
    for (const [v, l] of Object.entries(this.lists)) {
      if (k.has(v)) next[v] = l;
      else changed = true;
    }
    if (changed) this.lists = next;
  }

  /** Sign-out / tests. */
  clear(): void {
    this.lists = {};
    this.inflight.clear();
  }

  private set(vault: string, l: ForeignList): void {
    this.lists = { ...this.lists, [vault]: l };
  }
}

export const foreignNotes = new ForeignNotes();
