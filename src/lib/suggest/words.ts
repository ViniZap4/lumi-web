// Words already used (SPEC-PARTE2 §13, suggestions v2): typing `pla`
// offers `planejamento` when the note or the book uses it. Scanning is
// off the typing path (scan.ts, book-index.ts); here are the word
// tokenizer, the per-book table and the pure provider. Rules pinned in
// spec/vectors/suggest/README.md.

import { fold } from './snippets.ts';

/** Spelling → occurrences, in first-seen order. */
export type WordCounts = Map<string, number>;

export const WORD_MIN = 5;
export const WORD_MAX = 40;
export const WORD_CAP = 20_000;
export const WORD_ITEMS = 8;

const WORD = /[\p{L}\p{N}][\p{L}\p{M}\p{N}_-]*/gu;
const HAS_LETTER = /\p{L}/u;
// Blanked before tokenizing: code spans, URLs, link destinations, <…>.
const NOT_WORDS = /`+[^`\n]*`+|[a-z][a-z0-9+.-]*:\/\/\S+|\]\([^)\n]*\)|<[^>\n]*>/gi;
const FENCE = /^\s{0,3}(`{3,}|~{3,})/;

/** Add the words of one prose line to `out`. */
export function lineWords(line: string, out: WordCounts): void {
  const clean = line.replace(NOT_WORDS, ' ');
  for (const m of clean.matchAll(WORD)) {
    const w = m[0].replace(/[-_]+$/, '');
    if (!HAS_LETTER.test(w)) continue;
    const len = [...w.normalize('NFC')].length;
    if (len < WORD_MIN || len > WORD_MAX) continue;
    out.set(w, (out.get(w) ?? 0) + 1);
  }
}

/** Words of a whole note: frontmatter and fenced code skipped. */
export function scanWords(text: string, skipLine = -1): WordCounts {
  const lines = text.split('\n');
  const out: WordCounts = new Map();
  let i = 0;
  if (lines[0]?.trimEnd() === '---') {
    for (let j = 1; j < lines.length; j++) {
      const l = lines[j].trimEnd();
      if (l === '---' || l === '...') {
        i = j + 1;
        break;
      }
    }
  }
  let fence: string | null = null;
  for (; i < lines.length; i++) {
    const l = lines[i];
    const f = FENCE.exec(l);
    if (fence) {
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length && l.trim() === f[1]) fence = null;
      continue;
    }
    if (f) {
      fence = f[1];
      continue;
    }
    if (i !== skipLine) lineWords(l, out);
  }
  return out;
}

export interface WordGroup {
  /** Folded key (NFD, no marks, lowercase): what a prefix matches. */
  fold: string;
  /** Most-used spelling (first seen on a tie). */
  word: string;
  note: number;
  book: number;
  len: number;
}

/** The book's words, sorted by folded key for prefix lookups. */
export class WordTable {
  readonly groups: WordGroup[];

  constructor(note: WordCounts | null, others: Iterable<WordCounts>, cap = WORD_CAP) {
    const byLower = new Map<string, { note: number; book: number; spell: Map<string, number> }>();
    const add = (counts: WordCounts, isNote: boolean) => {
      for (const [w, n] of counts) {
        const k = w.toLowerCase();
        let g = byLower.get(k);
        if (!g) {
          if (byLower.size >= cap) continue;
          g = { note: 0, book: 0, spell: new Map() };
          byLower.set(k, g);
        }
        if (isNote) g.note += n;
        g.book += n;
        g.spell.set(w, (g.spell.get(w) ?? 0) + n);
      }
    };
    if (note) add(note, true);
    for (const c of others) add(c, false);
    this.groups = [];
    for (const g of byLower.values()) {
      let word = '';
      let best = -1;
      for (const [w, n] of g.spell) if (n > best) (word = w), (best = n);
      this.groups.push({ fold: fold(word), word, note: g.note, book: g.book, len: [...word.normalize('NFC')].length });
    }
    this.groups.sort((a, b) => (a.fold < b.fold ? -1 : a.fold > b.fold ? 1 : 0));
  }

  /** Groups whose folded key starts with `prefix` (folded). */
  withPrefix(prefix: string): WordGroup[] {
    const g = this.groups;
    let lo = 0;
    let hi = g.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (g[mid].fold < prefix) lo = mid + 1;
      else hi = mid;
    }
    const out: WordGroup[] = [];
    for (let i = lo; i < g.length && g[i].fold.startsWith(prefix); i++) out.push(g[i]);
    return out;
  }
}

const TAIL = /[\p{L}\p{M}\p{N}_-]+$/u;
const HEAD = /^[\p{L}\p{M}\p{N}_-]/u;
const BAD_BEFORE = new Set(['#', '/', '\\', '@', ':', '.']);

export interface WordMatch {
  /** Line offset of the prefix. */
  from: number;
  prefix: string;
}

/** The word prefix the caret ends, or null. */
export function wordPrefix(before: string, after: string): WordMatch | null {
  if (HEAD.test(after)) return null;
  const m = TAIL.exec(before);
  if (!m) return null;
  const lead = /^[-_]*/.exec(m[0])![0].length;
  const prefix = m[0].slice(lead);
  if ([...prefix].length < 3) return null;
  const from = before.length - prefix.length;
  if (BAD_BEFORE.has(before[from - 1])) return null;
  // Not inside a URL: the whitespace-delimited token has no `://`.
  const token = /\S*$/.exec(before)![0];
  if (token.includes('://')) return null;
  return { from, prefix };
}

export interface WordItem {
  word: string;
  insert: string;
  count: number;
}

/** Ranked completions of `prefix`. */
export function wordItems(table: WordTable, prefix: string): WordItem[] {
  const fp = fold(prefix);
  const need = [...prefix.normalize('NFC')].length + 2;
  const cands = table.withPrefix(fp).filter((g) => g.len >= need);
  cands.sort((a, b) => b.note - a.note || b.book - a.book || a.len - b.len || (a.fold < b.fold ? -1 : a.fold > b.fold ? 1 : 0));
  const upper = prefix[0] !== prefix[0].toLowerCase() && prefix[0] === prefix[0].toUpperCase();
  return cands.slice(0, WORD_ITEMS).map((g) => {
    const cp = [...g.word];
    const insert = upper ? cp[0].toUpperCase() + cp.slice(1).join('') : g.word;
    return { word: g.word, insert, count: g.book };
  });
}
