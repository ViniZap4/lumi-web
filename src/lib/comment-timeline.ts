// `[!comment]` callouts as a timeline (SPEC-QUADRO-VIVO §10.1, owner
// v0.4.1): a rendered comment reads like the issue panel's Activity — an
// avatar dot, the author, a relative time — not a callout box. Replies
// (`re ^cN`) sit indented on a connector line; resolved (folded) threads
// keep their fold with a quiet "resolvida". Comment markdown is scaled
// down and its headings never grow past body + 2 steps. DOM pass over
// rendered markdown (rendered-enhance, lazy chunk): the source and the
// LFM tree are untouched; malformed headers keep the plain callout look.
// Text only (textContent), never markup from the note.

import { relTime } from './reltime.ts';
import tq from './i18n/catalog/quadro.ts';

const HEAD = /^@([A-Za-z0-9._-]{1,64})( \(agente\))? · (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})((?: · [^·]+?)*)\s*$/u;

export interface CommentHead {
  author: string;
  agent: boolean;
  at: string;
  edited: boolean;
  re: string | null;
}

/** The header of a comment title (the trailing `^id` already removed). */
export function parseCommentHead(title: string): CommentHead | null {
  const m = HEAD.exec(title.replace(/(?<!\bre)\s+\^c\d+\s*$/u, '').trim());
  if (!m) return null;
  const rest = m[5] ?? '';
  const re = /· re \^(c\d+)/u.exec(rest);
  return { author: m[1], agent: !!m[2], at: `${m[3]}T${m[4]}`, edited: /· editado\b/u.test(rest), re: re ? re[1] : null };
}

let injected = false;
function ensureStyles(): void {
  if (injected || typeof document === 'undefined') return;
  injected = true;
  const el = document.createElement('style');
  el.dataset.lumi = 'comment-timeline';
  el.textContent = CSS;
  document.head.appendChild(el);
}

function span(cls: string, text: string): HTMLSpanElement {
  const s = document.createElement('span');
  s.className = cls;
  s.textContent = text;
  return s;
}

/** Turns the comment callouts under `root` into timeline entries. Idempotent. */
export function enhanceComments(root: ParentNode, now: number = Date.now()): void {
  const els = root.querySelectorAll<HTMLElement>('.md-callout[data-callout="comment"]:not([data-cmt])');
  if (!els.length) return;
  ensureStyles();
  for (const el of els) {
    const title = el.querySelector<HTMLElement>(':scope > .md-callout-title');
    const h = title ? parseCommentHead(title.textContent ?? '') : null;
    if (!title || !h) {
      el.dataset.cmt = 'plain';
      continue;
    }
    el.dataset.cmt = h.re ? 'reply' : 'root';
    el.classList.add('md-cmt');
    if (h.agent) el.classList.add('md-cmt-agent');
    const abs = `${h.at.slice(0, 10)} ${h.at.slice(11)}`;
    title.replaceChildren(
      span('md-cmt-av', h.author.slice(0, 1).toUpperCase()),
      span('md-cmt-who', h.author),
      ...(h.agent ? [span('md-cmt-tag', tq.comments.agent)] : []),
      Object.assign(span('md-cmt-at', relTime(h.at, now) || abs), { title: abs }),
      ...(h.edited ? [span('md-cmt-ed', tq.timeline.edited)] : []),
      ...(el.tagName === 'DETAILS' && !h.re ? [span('md-cmt-res', tq.comments.resolved)] : []),
    );
  }
}

const CSS = `
.md-callout.md-cmt { --av: 1.5rem; position: relative; padding: 0.1em 0 0.35em calc(var(--av) + 0.65em); border: 0; border-radius: 0; background: none; }
.md-callout.md-cmt + .md-callout.md-cmt, .md-b:has(> .md-cmt) + .md-b:has(> .md-cmt) { margin-top: 0.25em; }
.md-callout.md-cmt::after { content: ''; position: absolute; left: calc(var(--av) / 2 - 0.5px); top: calc(var(--av) + 0.3em); bottom: -0.5em; width: 1px; background: var(--hairline, color-mix(in oklch, var(--ink-3) 30%, transparent)); }
.md-callout.md-cmt[data-cmt='reply'] { margin-left: calc(var(--av) + 0.65em); --av: 1.25rem; }
.md-callout.md-cmt[data-cmt='reply']::before { content: ''; position: absolute; left: calc(-0.65em - var(--av) / 2 - 0.3rem); top: -0.6em; width: calc(0.65em + 0.3rem); height: calc(0.6em + var(--av) / 2); border-left: 1px solid var(--hairline, color-mix(in oklch, var(--ink-3) 30%, transparent)); border-bottom: 1px solid var(--hairline, color-mix(in oklch, var(--ink-3) 30%, transparent)); border-bottom-left-radius: 0.5rem; }
.md-cmt > .md-callout-title { display: flex; align-items: baseline; flex-wrap: wrap; gap: 0.45em; font-size: 0.84em; font-weight: 400; color: var(--ink-3); letter-spacing: 0; }
.md-cmt > .md-callout-title::before { display: none; }
.md-cmt .md-cmt-av { position: absolute; left: 0; top: 0; width: var(--av); height: var(--av); border-radius: 50%; display: grid; place-items: center; font-size: 0.68rem; font-weight: 650; color: var(--color-accent); background: color-mix(in oklch, var(--color-accent) 16%, transparent); }
.md-cmt.md-cmt-agent .md-cmt-av { color: var(--color-secondary); background: color-mix(in oklch, var(--color-secondary) 16%, transparent); border-radius: 0.4rem; }
.md-cmt .md-cmt-who { color: var(--ink-1, var(--color-text)); font-weight: 600; }
.md-cmt .md-cmt-tag, .md-cmt .md-cmt-res { font-size: 0.92em; padding: 0 0.4em; border-radius: 0.4em; background: color-mix(in oklch, currentColor 8%, transparent); }
.md-cmt .md-cmt-at { font-variant-numeric: tabular-nums; }
.md-cmt .md-cmt-ed::before, .md-cmt .md-cmt-at::before { content: '·'; margin-right: 0.45em; }
.md-cmt > .md-callout-body { margin-top: 0.15em; font-size: 0.94em; }
.md-cmt > .md-callout-body :is(h1, h2, h3) { font-size: 1.08em; margin: 0.5em 0 0.2em; border: 0; padding: 0; }
.md-cmt > .md-callout-body :is(h4, h5, h6) { font-size: 1em; margin: 0.4em 0 0.15em; }
.md-cmt > .md-callout-body :is(h1, h2, h3, h4, h5, h6)::after { display: none; }
details.md-cmt:not([open]) { opacity: 0.8; }
details.md-cmt > summary { cursor: pointer; }
`;
