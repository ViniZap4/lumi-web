// Tags (SPEC-PROJECTS-V2 §4.3, §6.1): the colour of a tag chip from the
// book's `issues.labels` palette tone names, the known tags of a book (the
// registry first, then what the rows use) and the `#tag` completion of the
// filter bar and the capture line. Pure; the views draw.

import type { IssueRegistry } from '../ops/projects2-parse.ts';
import { foldStatus } from '../ops/status.ts';
import type { Row } from './types.ts';

/** Palette tone names → theme tokens (a tone is never a hex value). */
const TONES: Record<string, string> = {
  red: 'var(--color-error)',
  orange: 'var(--color-warning)',
  yellow: 'var(--color-warning)',
  green: 'var(--ok)',
  teal: 'var(--color-primary)',
  cyan: 'var(--color-info)',
  blue: 'var(--color-info)',
  indigo: 'var(--color-secondary)',
  purple: 'var(--color-secondary)',
  violet: 'var(--color-secondary)',
  pink: 'var(--color-accent)',
  accent: 'var(--color-accent)',
  primary: 'var(--color-primary)',
  secondary: 'var(--color-secondary)',
  info: 'var(--color-info)',
  warning: 'var(--color-warning)',
  error: 'var(--color-error)',
  ok: 'var(--ok)',
  gray: 'var(--ink-3)',
  grey: 'var(--ink-3)',
};
const NUMBERED = ['var(--color-primary)', 'var(--color-secondary)', 'var(--color-accent)', 'var(--color-info)', 'var(--ok)', 'var(--color-warning)'];

/** The CSS colour of a tone name or 1 to 6; undefined = the neutral tone. */
export function toneColor(tone: string | undefined | null): string | undefined {
  if (!tone) return undefined;
  if (/^[1-6]$/.test(tone)) return NUMBERED[Number(tone) - 1];
  return TONES[tone];
}

/** Inline style of a tag chip: the tone tints the chip; unknown tags stay neutral. */
export function labelStyle(reg: IssueRegistry | null | undefined, id: string): string {
  const c = toneColor(reg?.label(id)?.color);
  return c ? `--tag: ${c}` : '';
}

/** The spelling the registry gives a tag (an unknown tag as written). */
export function labelName(reg: IssueRegistry | null | undefined, id: string): string {
  return reg?.label(id)?.id ?? id;
}

/** Known tags: registry order first, then the rows' own by use count. */
export function knownLabels(reg: IssueRegistry | null | undefined, rows: readonly Row[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (l: string): void => {
    const f = foldStatus(l);
    if (f && !seen.has(f)) {
      seen.add(f);
      out.push(l);
    }
  };
  for (const l of reg?.labels ?? []) add(l.id);
  const use = new Map<string, { name: string; n: number }>();
  for (const r of rows)
    for (const l of r.labels ?? []) {
      const f = foldStatus(l);
      const u = use.get(f);
      if (u) u.n++;
      else use.set(f, { name: l, n: 1 });
    }
  for (const u of [...use.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name))) add(u.name);
  return out;
}

export interface Completion {
  /** Offset of the `#` (or `-#`) token start and the end of the token text. */
  from: number;
  to: number;
  /** What the user typed after the sigil (quotes dropped). */
  typed: string;
  /** Whether the token is `-#` (a filter negation). */
  negate: boolean;
  items: string[];
}

/** The `#tag` token under the caret and the known tags that complete it. */
export function completeLabel(text: string, caret: number, known: readonly string[], max = 6): Completion | null {
  let a = caret;
  while (a > 0 && !/\s/.test(text[a - 1])) a--;
  let b = caret;
  while (b < text.length && !/\s/.test(text[b])) b++;
  const tok = text.slice(a, b);
  const m = /^(-?)#(.*)$/.exec(tok);
  if (!m || text[a - 1] === '\\') return null;
  // After a comma (an OR list) the part being typed is the last one.
  const upto = text.slice(a, caret);
  const lastComma = upto.lastIndexOf(',');
  const start = lastComma >= 0 ? a + lastComma + 1 : a + m[1].length + 1;
  const typed = text.slice(start, caret).replace(/"/g, '');
  const f = foldStatus(typed);
  const items = known.filter((k) => foldStatus(k) !== f && foldStatus(k).startsWith(f)).slice(0, max);
  const exact = known.find((k) => foldStatus(k) === f);
  if (exact && !items.length) return null;
  if (!items.length) return null;
  return { from: start, to: caret, typed, negate: m[1] === '-', items };
}

/** The text with the completion applied (a tag with a space is quoted). */
export function applyCompletion(text: string, c: Completion, label: string): { text: string; caret: number } {
  const v = /\s/.test(label) ? `"${label}"` : label;
  const next = text.slice(0, c.from) + v + text.slice(c.to);
  return { text: next, caret: c.from + v.length };
}

/** The tags typed in the header editor (`#sync #spec`, `sync, spec`, `#"duas palavras"`), spelled as the registry spells them. */
export function parseTagList(text: string, reg?: IssueRegistry | null): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const m of text.matchAll(/#?"([^"]*)"|([^\s,]+)/g)) {
    let v = (m[1] ?? m[2] ?? '').trim();
    if (v.startsWith('#')) v = v.slice(1).replace(/^"|"$/g, '');
    v = v.trim();
    if (!v) continue;
    v = reg?.label(v)?.id ?? v;
    const f = foldStatus(v);
    if (!seen.has(f)) {
      seen.add(f);
      out.push(v);
    }
  }
  return out;
}

/** `issue.set labels` as a delta against the current tags (concurrent adds both survive). */
export function labelsDelta(current: readonly string[], next: readonly string[]): { add: string[]; remove: string[] } {
  const cf = new Set(current.map(foldStatus));
  const nf = new Set(next.map(foldStatus));
  return { add: next.filter((l) => !cf.has(foldStatus(l))), remove: current.filter((l) => !nf.has(foldStatus(l))) };
}

/** The text the header editor starts from. */
export function tagsText(labels: readonly string[]): string {
  return labels.map((l) => (/\s/.test(l) ? `#"${l}"` : '#' + l)).join(' ');
}
