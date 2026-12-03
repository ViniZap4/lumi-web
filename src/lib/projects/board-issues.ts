// Project boards (projects v2 §2): every card of a backlog / sprint
// board is an issue note, and its chips come from the issue's
// frontmatter. Pure helpers: which issue a card links, and the card text
// the board shows (the card's own tokens win; the issue fills the rest).

import { parseTokens } from '../ops/tokens.ts';
import type { Issue } from './api.ts';

/** The book path a link on `fromPath` points at ('' when not a note link). */
export function resolveRel(fromPath: string, href: string): string {
  let h = href.trim().replace(/^<|>$/g, '');
  if (!h || /^[a-z][a-z0-9+.-]*:/i.test(h) || h.startsWith('#')) return '';
  h = h.replace(/#.*$/, '');
  try {
    h = decodeURIComponent(h);
  } catch {
    /* keep it raw */
  }
  const base = h.startsWith('/') ? [] : fromPath.split('/').slice(0, -1);
  for (const seg of h.replace(/^\/+/, '').split('/')) {
    if (seg === '..') base.pop();
    else if (seg && seg !== '.') base.push(seg);
  }
  return base.join('/');
}

const MD_LINK = /\[[^\]]*\]\((<[^>]+>|[^)\s]+)\)/;
const WIKI = /\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/;

/** The issue a card stands for: the first link on its first line that
 *  resolves to one of `issues` (SPEC-PROJECTS §1). */
export function issueOfCard(cardText: string, boardPath: string, issues: ReadonlyMap<string, Issue>): Issue | null {
  const first = cardText.split('\n', 1)[0];
  const md = MD_LINK.exec(first);
  const wk = WIKI.exec(first);
  // Whichever link comes first on the line.
  const order = [md && { i: md.index, md: true }, wk && { i: wk.index, md: false }].filter(Boolean).sort((a, b) => a!.i - b!.i) as { i: number; md: boolean }[];
  for (const o of order) {
    if (o.md) {
      const p = resolveRel(boardPath, md![1]);
      const hit = issues.get(p) ?? issues.get(p + '.md');
      if (hit) return hit;
    } else {
      const t = wk![1].trim().replace(/\.md$/, '');
      const low = t.toLowerCase();
      for (const [path, is] of issues) {
        const stem = path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/, '').toLowerCase();
        if (path.toLowerCase() === low + '.md' || path.toLowerCase().endsWith('/' + low + '.md') || stem === low) return is;
      }
    }
  }
  return null;
}

/** The card text the board renders for an issue card: its own first
 *  line plus canonical tokens for the issue fields it does not carry
 *  (inline tokens on legacy cards win). Never written back. */
export function withIssueTokens(cardText: string, is: Issue | null): string {
  if (!is) return cardText;
  const nl = cardText.indexOf('\n');
  const line = nl < 0 ? cardText : cardText.slice(0, nl);
  const rest = nl < 0 ? '' : cardText.slice(nl);
  const have = new Set(parseTokens(line).map((t) => t.field));
  const add: string[] = [];
  if (is.due && !have.has('due')) add.push(`@{${is.due}}`);
  if (is.start && !/🛫/.test(line)) add.push(`🛫 ${is.start}`);
  if (is.priority && /^p[1-3]$/.test(is.priority) && !have.has('priority')) add.push(`#${is.priority}`);
  if (is.assignee && !have.has('assignee') && /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(is.assignee)) add.push(`@${is.assignee}`);
  if (is.est != null && !have.has('est') && is.est !== 1) add.push(`[est:: ${is.est}]`);
  const tags = new Set(parseTokens(line).filter((t) => t.field === 'tag').map((t) => t.value));
  for (const l of is.labels ?? []) if (/^[\p{L}\p{N}_/-]+$/u.test(l) && !tags.has(l)) add.push(`#${l}`);
  if (!add.length) return cardText;
  // Before a trailing ^id (it must stay the last token).
  const m = /([ \t]\^[A-Za-z0-9-]+[ \t]*)$/.exec(line);
  const head = m ? line.slice(0, m.index) : line;
  return `${head} ${add.join(' ')}${m ? m[1] : ''}${rest}`;
}

/** The issue key shown on a card (`APP-7`). */
export function issueKey(is: Issue): string | null {
  return is.key ?? (/(?:^|\/)([A-Z][A-Z0-9]{1,9}-\d+)[^/]*\.md$/.exec(is.path)?.[1] ?? null);
}

/** Cards of a project board that are not issues yet (the batch
 *  "Converter cartões em issues"). */
export function nonIssueCards<T extends { text: string }>(cards: readonly T[], boardPath: string, issues: ReadonlyMap<string, Issue>): T[] {
  return cards.filter((c) => c.text.trim() && !issueOfCard(c.text, boardPath, issues));
}
