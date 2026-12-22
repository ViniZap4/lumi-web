// Início's book groups (SPEC-PARTE2 §2.1 item 3, §2.2, LUMI-165). Pure.
//
// - One account and no server groups: no headers, one plain list.
// - More than one account: books under account headers (`user@server`,
//   "Este aparelho" for local books), groups in the order of their first
//   book in the manual order, manual order inside (LUMI-292).
// - Inside an account, when the server reports `group` on a vault: a
//   second level, "Pessoais", each group by name, "Organização", in that
//   order (books without a group first, under no header).
// Headers are not cursor rows. The filter matches header text too: a
// matching header keeps its whole group.

import { matches } from '../list-motion.ts';
import type { BookGroup } from '../book-access.ts';

export interface GroupBook {
  id: string;
  name: string;
  account: string;
  server_url: string;
}

export interface HomeSection<B extends GroupBook> {
  key: string;
  /** Header text, null for none. */
  header: string | null;
  level: 1 | 2;
  books: B[];
}

export interface GroupLabels {
  thisDevice: string;
  personal: string;
  org: string;
  server: (url: string) => string;
}

const KIND_RANK: Record<string, number> = { none: 0, personal: 1, group: 2, org: 3 };

export function accountLabel(b: GroupBook, l: GroupLabels): string {
  if (!b.server_url) return l.thisDevice;
  const server = l.server(b.server_url); // '' when there is only one
  return server ? `${b.account}@${server}` : '@' + b.account;
}

/** `books` in manual order → the sections to draw, filtered by `query`. */
export function homeSections<B extends GroupBook>(books: readonly B[], groupOf: (b: B) => BookGroup | null, l: GroupLabels, query = ''): HomeSection<B>[] {
  const accounts: { key: string; label: string; books: B[] }[] = [];
  for (const b of books) {
    const key = b.server_url ? `${b.server_url}|${b.account}` : 'local';
    let a = accounts.find((x) => x.key === key);
    if (!a) accounts.push((a = { key, label: accountLabel(b, l), books: [] }));
    a.books.push(b);
  }
  const multi = accounts.length > 1;
  const q = query.trim();
  const out: HomeSection<B>[] = [];
  for (const a of accounts) {
    const acctHit = multi && !!q && matches(a.label, q);
    const subs: { key: string; header: string | null; rank: number; books: B[] }[] = [];
    for (const b of a.books) {
      const g = groupOf(b);
      const key = g ? `${g.kind}:${g.name}` : 'none';
      let s = subs.find((x) => x.key === key);
      if (!s) subs.push((s = { key, header: g ? (g.kind === 'personal' ? l.personal : g.kind === 'org' ? l.org : g.name) : null, rank: KIND_RANK[g?.kind ?? 'none'], books: [] }));
      s.books.push(b);
    }
    subs.sort((x, y) => x.rank - y.rank || (x.rank === 2 ? (x.header ?? '').localeCompare(y.header ?? '') : 0));
    const second = subs.some((s) => s.header != null);
    const kept: HomeSection<B>[] = [];
    for (const s of subs) {
      const subHit = acctHit || (second && s.header != null && !!q && matches(s.header, q));
      const bs = !q || subHit ? s.books : s.books.filter((b) => matches(`${b.name} ${b.account}`, q));
      if (bs.length) kept.push({ key: a.key + '/' + s.key, header: second ? s.header : null, level: 2, books: bs });
    }
    if (!kept.length) continue;
    if (multi) out.push({ key: a.key, header: a.label, level: 1, books: [] });
    out.push(...kept);
  }
  return out;
}
