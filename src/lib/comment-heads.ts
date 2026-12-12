// The conversation line's read of a note (docs/SPEC-QUADRO-VIVO.md §10.5):
// comment headers and threads only, without bodies or offsets, so the line
// stays out of the `lumi-ops` planner chunk (ops/comments.ts, which the
// sheet loads with itself). The same block and thread rules as
// `parseComments` (comment-heads.test.ts holds it to the comment vectors).
// Pure; no DOM.

import type { ConvThread } from './notaline.ts';

const HEAD = /^>[ \t]?\[!([A-Za-z]+)\]([+-]?)(.*)$/;
const ID = 'c[1-9][0-9]{0,8}';
const TITLE = new RegExp('^@([A-Za-z0-9._-]{1,64})( \\(agente\\))? · (\\d{4}-\\d{2}-\\d{2}) (\\d{2}:\\d{2})( · editado)?(?: · re \\^(' + ID + '))? \\^(' + ID + ')$');
const FM_OPEN = /^---[ \t]*$/;
const FM_CLOSE = /^(?:---|\.\.\.)[ \t]*$/;

interface Head {
  id: string;
  author: string;
  agent: boolean;
  at: string;
  resolved: boolean;
  re?: string;
}

function validTime(d: string, hm: string): boolean {
  const [y, mo, dd] = d.split('-').map(Number);
  const [h, mi] = hm.split(':').map(Number);
  if (mo < 1 || mo > 12 || dd < 1 || h > 23 || mi > 59) return false;
  return new Date(Date.UTC(y, mo - 1, dd)).getUTCDate() === dd;
}

/** The well-formed comment headers of a note, in order. */
export function commentHeads(text: string): Head[] {
  if (!/\[!comment\]/i.test(text)) return [];
  const ls = text.split('\n').map((l) => (l.endsWith('\r') ? l.slice(0, -1) : l));
  const out: Head[] = [];
  let i = 0;
  if (ls.length && FM_OPEN.test(ls[0])) {
    const close = ls.findIndex((l, k) => k > 0 && FM_CLOSE.test(l));
    if (close > 0) i = close + 1;
  }
  let fence = '';
  for (; i < ls.length; i++) {
    const trim = ls[i].replace(/^[ \t]+/, '');
    if (fence) {
      if (trim.startsWith(fence)) fence = '';
      continue;
    }
    if (trim.startsWith('```') || trim.startsWith('~~~')) {
      fence = trim.slice(0, 3);
      continue;
    }
    const m = HEAD.exec(ls[i]);
    if (!m || m[1].toLowerCase() !== 'comment') continue;
    while (i + 1 < ls.length && ls[i + 1].startsWith('>')) i++; // the block's body
    const t = TITLE.exec(m[3].trim());
    if (!t || !validTime(t[3], t[4])) continue;
    out.push({ id: t[7], author: t[1], agent: t[2] !== undefined, at: `${t[3]} ${t[4]}`, resolved: m[2] === '-', ...(t[6] ? { re: t[6] } : {}) });
  }
  return out;
}

/** The threads as the conversation line reads them (the root decides
 *  resolved; a reply to a missing root starts its own thread). */
export function convThreads(text: string): ConvThread[] {
  const hs = commentHeads(text);
  const byID = new Map<string, Head>();
  for (const h of hs) if (!byID.has(h.id)) byID.set(h.id, h);
  const threads: (ConvThread & { comments: ConvThread['comments'][number][] })[] = [];
  const at = new Map<string, number>();
  for (const h of hs) {
    const root = h.re || h.id;
    let k = at.get(root);
    if (k === undefined) {
      k = threads.length;
      at.set(root, k);
      const r = byID.get(root);
      threads.push({ root, resolved: r ? r.resolved : h.resolved, comments: [] });
    }
    threads[k].comments.push({ id: h.id, author: h.author, agent: h.agent, at: h.at });
  }
  return threads;
}
