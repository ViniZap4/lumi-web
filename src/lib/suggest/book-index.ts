// In-memory index of one book for the editor suggestions (SPEC-PARTE2
// §13): per-note facts (scan.ts) aggregated into tag / frontmatter-key
// counts and the media list. Filled off the typing path: the open note
// is rescanned at idle, the other notes are fetched one at a time at
// idle priority and skipped while their `updated_at` is unchanged.
// Never persisted (LGPD); dropped with the book.

import type { NoteSummary } from '../types.ts';
import { factsFromContent, EMPTY_FACTS, type NoteFacts } from './scan.ts';
import { WordTable } from './words.ts';

export const CRAWL_CAP = 500;

interface Entry {
  updated: string;
  facts: NoteFacts;
}

export interface Counted {
  name: string;
  count: number;
}

export class BookIndex {
  private entries = new Map<string, Entry>();
  /** The open note's live facts (rescanned from the editor). */
  private live = new Map<string, NoteFacts>();
  private agg: { tags: Counted[]; fmKeys: Counted[]; media: string[] } | null = null;
  /** Words table (suggestions v2): rebuilt off the typing path by
   *  `buildWords`, read as is (possibly one scan stale) by queries. */
  private wordsTable: WordTable | null = null;
  private wordsFor: string | null = null;
  private wordsDirty = true;

  /** Facts of a note fetched at `updated`. */
  set(id: string, updated: string, facts: NoteFacts): void {
    this.entries.set(id, { updated, facts });
    this.agg = null;
    this.wordsDirty = true;
  }

  /** The editor's current view of a note (wins over the fetched one). */
  setLive(id: string, facts: NoteFacts): void {
    this.live.set(id, facts);
    this.agg = null;
    this.wordsDirty = true;
  }

  dropLive(id: string): void {
    if (this.live.delete(id)) {
      this.agg = null;
      this.wordsDirty = true;
    }
  }

  has(id: string, updated: string): boolean {
    return this.entries.get(id)?.updated === updated;
  }

  facts(id: string): NoteFacts | null {
    return this.live.get(id) ?? this.entries.get(id)?.facts ?? null;
  }

  /** Forget notes no longer in the book. */
  retain(ids: ReadonlySet<string>): void {
    for (const id of this.entries.keys()) {
      if (!ids.has(id)) {
        this.entries.delete(id);
        this.agg = null;
        this.wordsDirty = true;
      }
    }
  }

  get size(): number {
    return this.entries.size;
  }

  private aggregate(): NonNullable<BookIndex['agg']> {
    if (this.agg) return this.agg;
    const tags = new Map<string, Counted>();
    const keys = new Map<string, Counted>();
    const media = new Set<string>();
    const ids = new Set([...this.entries.keys(), ...this.live.keys()]);
    for (const id of ids) {
      const f = this.facts(id) ?? EMPTY_FACTS;
      // Case-insensitive merge; the first spelling seen is shown.
      const seen = new Set<string>();
      for (const t of f.tags) {
        const k = t.toLowerCase();
        if (seen.has(k)) continue;
        seen.add(k);
        const c = tags.get(k);
        if (c) c.count++;
        else tags.set(k, { name: t, count: 1 });
      }
      for (const key of f.fmKeys) {
        const c = keys.get(key);
        if (c) c.count++;
        else keys.set(key, { name: key, count: 1 });
      }
      for (const m of f.media) media.add(m);
    }
    const byCount = (a: Counted, b: Counted) => b.count - a.count || a.name.localeCompare(b.name);
    this.agg = { tags: [...tags.values()].sort(byCount), fmKeys: [...keys.values()].sort(byCount), media: [...media].sort() };
    return this.agg;
  }

  /** Rebuild the words table for the open note `self` (idle only). */
  buildWords(self: string | null): WordTable {
    if (this.wordsTable && !this.wordsDirty && this.wordsFor === self) return this.wordsTable;
    const others = [];
    for (const id of new Set([...this.entries.keys(), ...this.live.keys()])) if (id !== self) others.push((this.facts(id) ?? EMPTY_FACTS).words);
    this.wordsTable = new WordTable(self ? (this.facts(self)?.words ?? null) : null, others);
    this.wordsFor = self;
    this.wordsDirty = false;
    return this.wordsTable;
  }

  /** The last built words table (null before the first build). */
  words(): WordTable | null {
    return this.wordsTable;
  }

  tags(): readonly Counted[] {
    return this.aggregate().tags;
  }
  fmKeys(): readonly Counted[] {
    return this.aggregate().fmKeys;
  }
  media(): readonly string[] {
    return this.aggregate().media;
  }
}

// ---- crawl ---------------------------------------------------------------------

export interface FetchedNote {
  body: string;
  frontmatter?: Record<string, unknown> | null;
}

export interface CrawlDeps {
  /** `/content` of a note (throws offline / on errors). */
  fetch: (id: string) => Promise<FetchedNote>;
  /** Wait for an idle slot. */
  idle: () => Promise<void>;
  /** False once the crawl should stop (book closed, editor gone). */
  alive: () => boolean;
}

/** Notes worth (re)fetching: markdown, changed since indexed, capped. */
export function staleNotes(index: BookIndex, list: readonly NoteSummary[], skip: string | null, cap = CRAWL_CAP): NoteSummary[] {
  const out: NoteSummary[] = [];
  // Most recently updated first: they are the likeliest link targets.
  const sorted = [...list].sort((a, b) => (b.updated_at ?? '').localeCompare(a.updated_at ?? ''));
  for (const n of sorted.slice(0, cap)) {
    if (n.id === skip || n.kind === 'canvas') continue;
    if (!index.has(n.id, n.updated_at)) out.push(n);
  }
  return out;
}

/** Fetch and scan `todo` one note at a time; stops at the first error
 *  (offline) or when `alive()` turns false. Returns notes indexed. */
export async function crawl(index: BookIndex, todo: readonly NoteSummary[], d: CrawlDeps): Promise<number> {
  let n = 0;
  for (const note of todo) {
    await d.idle();
    if (!d.alive()) break;
    let got: FetchedNote;
    try {
      got = await d.fetch(note.id);
    } catch {
      break;
    }
    if (!d.alive()) break;
    index.set(note.id, note.updated_at, factsFromContent(got.body, got.frontmatter, note.path));
    n++;
  }
  return n;
}

/** Fetch one note now (the `[[note#` heading lookup). */
export async function indexOne(index: BookIndex, note: NoteSummary, fetch: CrawlDeps['fetch']): Promise<NoteFacts | null> {
  const have = index.facts(note.id);
  if (have && index.has(note.id, note.updated_at)) return have;
  try {
    const got = await fetch(note.id);
    const facts = factsFromContent(got.body, got.frontmatter, note.path);
    index.set(note.id, note.updated_at, facts);
    return facts;
  } catch {
    return have;
  }
}
