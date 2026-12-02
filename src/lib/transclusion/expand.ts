// Transclusion budget and the reference expansion (SPEC-LFM 1.2 §3.16,
// spec/vectors/transclusion/expand.cases.json). Pure.
//
// Rules, checked in this order for every block note embed met in a
// pre-order walk (host embeds are depth 1):
//   1. depth  — deeper than MAX_DEPTH (3): a chip, nothing fetched;
//   2. cycle  — (note, subpath) already on the chain from the host: a chip;
//   3. limit  — MAX_PER_NOTE (20) embeds were already resolved: a chip;
//   4. resolve — note missing or fragment null → "missing", else "ok"
//      (both count towards the limit) and the walk enters the fragment.

import { fragment } from './fragment.ts';
import { wikiKind, parseWikiEmbed } from '../embed-params.ts';

export const MAX_DEPTH = 3;
export const MAX_PER_NOTE = 20;

export type EmbedStatus = 'ok' | 'missing' | 'cycle' | 'depth' | 'limit';

/** Chain key of a fragment: the note and its subpath, case-folded. */
export function chainKey(noteKey: string, subpath: string | null | undefined): string {
  return noteKey + '\u0000' + (subpath ?? '').trim().toLowerCase();
}

export class TransclusionBudget {
  resolved = 0;
  constructor(readonly maxDepth = MAX_DEPTH, readonly max = MAX_PER_NOTE) {}

  /** Status before resolving (null: go ahead and resolve). */
  check(depth: number, chain: readonly string[], key: string): Exclude<EmbedStatus, 'ok' | 'missing'> | null {
    if (depth > this.maxDepth) return 'depth';
    if (chain.includes(key)) return 'cycle';
    if (this.resolved >= this.max) return 'limit';
    return null;
  }

  take(): void {
    this.resolved++;
  }
}

const EMBED_LINE = /^ {0,3}!\[\[([^[\]\n]+)\]\][ \t]*$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

export interface EmbedLine {
  line: number;
  raw: string;
  target: string;
  /** Subpath after the first `#` (heading path or `^id`), if any. */
  subpath?: string;
}

/** Block note embeds of a markdown body: a line that is only `![[…]]`
 *  (outside fenced code) whose target is not a media file. */
export function embedLines(body: string): EmbedLine[] {
  const out: EmbedLine[] = [];
  let fence: string | null = null;
  body.replace(/\r\n?/g, '\n').split('\n').forEach((l, i) => {
    const f = FENCE.exec(l);
    if (fence) {
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length && /^ {0,3}[`~]+[ \t]*$/.test(l)) fence = null;
      return;
    }
    if (f) {
      fence = f[1];
      return;
    }
    const m = EMBED_LINE.exec(l);
    if (!m) return;
    const e = parseEmbedTarget(m[1]);
    if (e) out.push({ line: i, raw: m[0].trim(), ...e });
  });
  return out;
}

/** `target#sub|alias|size` → target (may be empty: same note) + subpath; null for media. */
export function parseEmbedTarget(inner: string): { target: string; subpath?: string } | null {
  const w = parseWikiEmbed(inner);
  if (!w) return null;
  const target = w.target;
  if (target && wikiKind(target) !== 'note') return null;
  return w.heading ? { target, subpath: w.heading } : { target };
}

export interface BookNote {
  path: string;
  title?: string;
  body: string;
}

export interface ExpandStep {
  depth: number;
  embed: string;
  status: EmbedStatus;
  note?: string;
}

/** Wikilink resolution (path, then title, then file name; case-insensitive). */
export function resolveInBook(book: readonly BookNote[], target: string): BookNote | null {
  const lower = target.trim().toLowerCase().replace(/\.md$/i, '');
  if (!lower) return null;
  const path = (n: BookNote) => n.path.toLowerCase().replace(/\.md$/i, '');
  const base = (p: string) => p.slice(p.lastIndexOf('/') + 1);
  return (
    book.find((n) => path(n) === lower) ??
    book.find((n) => (n.title ?? '').trim().toLowerCase() === lower) ??
    book.find((n) => base(path(n)) === lower) ??
    null
  );
}

/** The reference walk the vectors pin: every block note embed met from
 *  `host`, in pre-order, with its status. */
export function expandPlan(book: readonly BookNote[], hostPath: string): ExpandStep[] {
  const host = book.find((n) => n.path === hostPath);
  if (!host) return [];
  const out: ExpandStep[] = [];
  const budget = new TransclusionBudget();
  const walk = (body: string, from: BookNote, depth: number, chain: string[]) => {
    for (const e of embedLines(body)) {
      const note = e.target ? resolveInBook(book, e.target) : from;
      const key = chainKey(note?.path ?? e.target.toLowerCase(), e.subpath);
      const st = budget.check(depth, chain, key);
      if (st) {
        out.push({ depth, embed: e.raw, status: st, ...(note ? { note: note.path } : {}) });
        continue;
      }
      budget.take();
      const frag = note ? fragment(note.body, e.subpath) : null;
      if (!note || frag === null) {
        out.push({ depth, embed: e.raw, status: 'missing', ...(note ? { note: note.path } : {}) });
        continue;
      }
      out.push({ depth, embed: e.raw, status: 'ok', note: note.path });
      walk(frag, note, depth + 1, [...chain, key]);
    }
  };
  walk(host.body, host, 1, [chainKey(host.path, '')]);
  return out;
}
