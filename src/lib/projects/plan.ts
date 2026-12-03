// Backlog / sprint boards for the project views: board.read cards joined
// with their issues (SPEC-PROJECTS §1: the issue of a card is the first
// link on its first line that resolves to an issue), estimates (issue
// `est`, else the card's `[est:: n]`, else 1) and the plan-mode
// selection → `sprint.plan` args. Pure.

import type { Issue } from './api.ts';

export interface CardAddr {
  h?: string;
  i?: number;
  lane?: string;
  id?: string;
}

export interface BoardCard {
  addr: CardAddr;
  text: string;
  checked?: boolean;
  status?: { symbol: string; type: string; modifier?: string };
  meta?: { est?: number; due?: string; created?: string; done?: string; priority?: string; assignees?: string[]; tags?: string[]; id?: string };
}

export interface BoardLane {
  title: string;
  cards: BoardCard[];
  complete?: boolean;
  wip?: number;
}

export interface BoardRead {
  format?: string;
  lanes: BoardLane[];
}

/** One card ready for a view. */
export interface PlanCard {
  key: string;
  lane: string;
  addr: CardAddr;
  title: string;
  est: number;
  /** est came from the issue or a token (false = the default 1). */
  estKnown: boolean;
  done: boolean;
  issue: Issue | null;
  created?: string;
  doneAt?: string;
  card: BoardCard;
}

function dirOf(p: string): string {
  const i = p.lastIndexOf('/');
  return i < 0 ? '' : p.slice(0, i);
}

function normPath(p: string): string {
  const out: string[] = [];
  for (const seg of p.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') out.pop();
    else out.push(seg);
  }
  return out.join('/');
}

const stem = (p: string) => p.slice(p.lastIndexOf('/') + 1).replace(/\.md$/i, '');

const MD_LINK = /\[[^\]]*\]\((<[^>]*>|[^)\s]+)\)/g;
const WIKI = /\[\[([^\]|#^]+)(?:[#^][^\]|]*)?(?:\|[^\]]*)?\]\]/g;

/** The issue a card's first line links to (markdown link relative to the
 *  board, or a wikilink by stem / path). */
export function issueOfCard(text: string, boardPath: string, issues: readonly Issue[]): Issue | null {
  const first = text.split('\n')[0];
  const byPath = new Map(issues.map((i) => [i.path, i]));
  const links: { kind: 'md' | 'wiki'; target: string; at: number }[] = [];
  for (const m of first.matchAll(MD_LINK)) {
    let t = m[1];
    if (t.startsWith('<')) t = t.slice(1, -1);
    if (/^[a-z][a-z0-9+.-]*:/i.test(t)) continue;
    try {
      t = decodeURI(t);
    } catch {
      /* keep */
    }
    links.push({ kind: 'md', target: t.split('#')[0], at: m.index ?? 0 });
  }
  for (const m of first.matchAll(WIKI)) links.push({ kind: 'wiki', target: m[1].trim(), at: m.index ?? 0 });
  links.sort((a, b) => a.at - b.at);
  for (const l of links) {
    if (l.kind === 'md') {
      const hit = byPath.get(normPath(dirOf(boardPath) + '/' + l.target));
      if (hit) return hit;
    } else {
      const t = l.target.replace(/\.md$/i, '');
      const hit = issues.find((i) => i.path.replace(/\.md$/i, '') === t) ?? issues.find((i) => stem(i.path) === t) ?? issues.find((i) => stem(i.path).toLowerCase() === t.toLowerCase());
      if (hit) return hit;
    }
  }
  return null;
}

/** Card text for display: first line, links reduced to their labels,
 *  tokens and block ids dropped. */
export function cardTitle(text: string): string {
  return text
    .split('\n')[0]
    .replace(/\[([^\]]*)\]\((?:<[^>]*>|[^)\s]+)\)/g, '$1')
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, (_, t: string) => t.split(/[#^]/)[0])
    .replace(/\[[a-z]+::[^\]]*\]/gi, '')
    .replace(/(?:✅|➕|❌|📅|⏳|🛫)\s*\d{4}-\d{2}-\d{2}/g, '')
    .replace(/@\{\d{4}-\d{2}-\d{2}\}/g, '')
    .replace(/\s\^[A-Za-z0-9-]+\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** board.read → view cards with issues and estimates. */
export function planCards(board: BoardRead, boardPath: string, issues: readonly Issue[]): PlanCard[] {
  const out: PlanCard[] = [];
  for (const lane of board.lanes) {
    lane.cards.forEach((c, i) => {
      const issue = issueOfCard(c.text, boardPath, issues);
      const tokenEst = c.meta?.est;
      // issue.list already applies the issue's est, else its card's token, else 1.
      const est = issue && typeof issue.est === 'number' ? issue.est : (tokenEst ?? 1);
      const done = !!lane.complete || !!c.checked || c.status?.type === 'DONE' || c.status?.type === 'CANCELLED';
      out.push({
        key: `${lane.title}#${i}#${c.addr.h ?? c.addr.id ?? ''}`,
        lane: lane.title,
        addr: c.addr,
        title: issue ? (issue.key ? `${issue.key} ${issue.title}` : issue.title) : cardTitle(c.text),
        est,
        estKnown: tokenEst !== undefined || (!!issue && issue.est !== undefined),
        done,
        issue,
        created: c.meta?.created,
        doneAt: c.meta?.done,
        card: c,
      });
    });
  }
  return out;
}

/** Σ estimates. */
export function sumEst(cards: readonly Pick<PlanCard, 'est'>[]): number {
  return Math.round(cards.reduce((a, c) => a + c.est, 0) * 100) / 100;
}

/** The `sprint.plan` args for the selected backlog cards, in board order. */
export function sprintPlanArgs(cards: readonly PlanCard[], selected: ReadonlySet<string>, sprint: string, backlog: string): { sprint: string; backlog: string; cards: CardAddr[] } {
  return { sprint, backlog, cards: cards.filter((c) => selected.has(c.key)).map((c) => ({ ...c.addr })) };
}

/** Sprints a backlog can plan into: the current one, then open ones that
 *  start later (by start date), never closed ones. */
export function plannableSprints<T extends { path: string; status?: string; start?: string; current?: boolean }>(sprints: readonly T[], current: string | undefined, today: string): T[] {
  const open = sprints.filter((s) => s.status !== 'closed');
  const cur = open.filter((s) => s.path === current || s.current);
  const later = open.filter((s) => !cur.includes(s) && (!s.start || s.start >= today)).sort((a, b) => (a.start ?? '9999').localeCompare(b.start ?? '9999'));
  const rest = open.filter((s) => !cur.includes(s) && !later.includes(s));
  return [...cur, ...later, ...rest];
}
