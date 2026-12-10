// The book's transclusion host (SPEC-LFM 1.2 §3.16): how rendered
// surfaces inside an open book resolve and load embedded notes. Set
// once per book view through Svelte context; MarkdownView, Live and the
// structured views read it. Same book only: targets resolve against the
// open book's note list, bodies come from the open live session (if the
// note is open) or the note-content cache keyed by (note, updated_at).

import { getContext, setContext } from 'svelte';
import type { TranscludeHost, TNote } from './transclude.ts';
import type { NoteSummary } from '../types.ts';

const KEY = Symbol('lumi-transclude');

/** The `[[name]]` of a note: its file name when unique in the book, else the path (no `.md`). */
export function linkName(note: TNote, notes: readonly { id: string; path: string }[]): string {
  const path = (note.path || note.id + '.md').replace(/^\/+/, '').replace(/\.md$/i, '');
  const base = (p: string) => p.slice(p.lastIndexOf('/') + 1).toLowerCase();
  const b = base(path);
  let dup = 0;
  for (const n of notes) if (base((n.path || n.id + '.md').replace(/\.md$/i, '')) === b) dup++;
  return dup > 1 ? path : path.slice(path.lastIndexOf('/') + 1);
}

export function setTranscludeHost(host: TranscludeHost): void {
  setContext(KEY, host);
}

export function getTranscludeHost(): TranscludeHost | undefined {
  try {
    return getContext<TranscludeHost | undefined>(KEY);
  } catch {
    return undefined;
  }
}

/** A live session's text (the note is open somewhere), observable. */
export interface LiveText {
  toString(): string;
  observe(fn: () => void): void;
  unobserve(fn: () => void): void;
}

export interface BookHostDeps {
  notes(): readonly NoteSummary[];
  /** The book's wikilink router (link-resolve.ts from `fromPath`, then title). */
  find(target: string, fromPath?: string): NoteSummary | null;
  /** Open live text of a note, if any. */
  live(noteID: string): LiveText | null;
  /** Cached / fetched body (throws when unavailable). */
  fetch(noteID: string): Promise<string>;
  /** Copy-link text of a heading (links contract §2). */
  copyLink?(note: TNote, heading: string, embed: boolean): Promise<string | null> | string | null;
  /** How many notes a wikilink target matches at the winning tier. */
  candidates?(target: string, fromPath: string): number;
  /** The book's id (internal link kind icons). */
  vault?(): string | null;
}

const LIVE_SETTLE_MS = 400;

/** The host for an open book. `bump()` re-runs every transclusion pass. */
export class BookTranscludeHost implements TranscludeHost {
  version = $state(0);
  private watched = new Map<string, { text: LiveText; fn: () => void }>();
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly deps: BookHostDeps) {}

  resolve(target: string, from: TNote | null): TNote | null {
    if (!target) return from;
    return this.deps.find(target, from?.path ?? '');
  }

  async load(note: TNote): Promise<string | null> {
    const live = this.deps.live(note.id);
    if (live) {
      this.watch(note.id, live);
      return live.toString();
    }
    try {
      return await this.deps.fetch(note.id);
    } catch {
      return null;
    }
  }

  linkable(): boolean {
    return true;
  }

  linkName(note: TNote): string {
    return linkName(note, this.deps.notes());
  }

  copyLink(note: TNote, heading: string, embed: boolean): Promise<string | null> | string | null {
    if (!note.path || !heading) return null;
    return this.deps.copyLink?.(note, heading, embed) ?? null;
  }

  candidates(target: string, from: TNote | null): number {
    return target ? (this.deps.candidates?.(target, from?.path ?? '') ?? 1) : 1;
  }

  linkCtx(from: TNote | null): { vaultID: string; notes: readonly NoteSummary[]; fromPath: string } | null {
    const vaultID = this.deps.vault?.() ?? null;
    return vaultID ? { vaultID, notes: this.deps.notes(), fromPath: from?.path ?? '' } : null;
  }

  bump(): void {
    this.version++;
  }

  /** Re-render when an open note's text changes (debounced). */
  private watch(id: string, text: LiveText): void {
    const cur = this.watched.get(id);
    if (cur?.text === text) return;
    if (cur) cur.text.unobserve(cur.fn);
    const fn = () => {
      if (this.timer) clearTimeout(this.timer);
      this.timer = setTimeout(() => {
        this.timer = null;
        this.bump();
      }, LIVE_SETTLE_MS);
    };
    text.observe(fn);
    this.watched.set(id, { text, fn });
  }

  dispose(): void {
    for (const { text, fn } of this.watched.values()) text.unobserve(fn);
    this.watched.clear();
    if (this.timer) clearTimeout(this.timer);
  }
}
