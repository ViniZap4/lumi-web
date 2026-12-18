// Transclusion DOM pass (SPEC-LFM 1.2 §3.16): fills the note-embed
// cards `lib/markdown.ts` renders (`div.md-embed-note[data-wiki]`) with
// the fragment they name, rendered by the same renderer and sanitiser.
//
// Lazy chunk: surfaces import it only when a rendered note holds a note
// embed. The walk follows TransclusionBudget (depth 3, cycle, 20 per
// rendered note) in document order; loads are prefetched in parallel,
// then consumed in order, so the decisions match the shared vectors.
//
// Read-only: nothing here writes to any note.

import type { NoteSummary } from '../types.ts';
import { renderBlocks, blocksToHTML, escapeHTML, wikiRaw } from '../markdown.ts';
import { fragment } from '@lumi/lfm/fragment';
import { embedExcerpt, withoutTitle } from './excerpt.ts';
import { TransclusionBudget, chainKey } from '@lumi/lfm/expand';
import { fmt } from '../i18n/core.svelte.ts';
import tl from '../i18n/catalog/links.ts';

export interface TNote {
  id: string;
  path: string;
  title?: string | null;
  updated_at?: string | null;
}

/** What a surface knows about its book. */
export interface TranscludeHost {
  /** Wikilink target → note of the same book ('' = `from`). */
  resolve(target: string, from: TNote | null): TNote | null;
  /** The note's body (frontmatter split off), or null when unavailable. */
  load(note: TNote): Promise<string | null>;
  /** Chips and headers link to the source (false: publish reader, unpublished). */
  linkable(note: TNote | null): boolean;
  /** Bumped when a note the surface may show changed (re-run the pass). */
  readonly version?: number;
  /** Shortest unambiguous `[[name]]` of a note (copy-link affordances). */
  linkName?(note: TNote): string;
  /** The text a heading's copy-link affordance copies (links contract §2). */
  copyLink?(note: TNote, heading: string, embed: boolean): Promise<string | null> | string | null;
  /** Notes a wikilink target matches at the winning tier (>1 = ambiguous). */
  candidates?(target: string, from: TNote | null): number;
  /** The book links resolve in (internal link kind icons, SPEC-CORES-TIPOS §8). */
  linkCtx?(from: TNote | null): { vaultID: string; notes: readonly NoteSummary[]; fromPath: string } | null;
}

export interface TranscludeOptions {
  /** Post-render pass for a filled fragment (code headers, mermaid…). */
  enhance?: (el: HTMLElement) => void;
  budget?: TransclusionBudget;
  depth?: number;
  chain?: string[];
  /** The floating panel (SPEC-QUADRO-VIVO §11): a top-level note embed is
   *  one linked line + a two-line excerpt, expandable in place. */
  compact?: boolean;
  /** Board cards and canvas nodes (SPEC-QUADRO-VIVO §11 compact embeds):
   *  a top-level embed carries an "abrir" link beside its source line;
   *  the card scale (headings ≤ body + 1 step, clipped with a fade) is
   *  `.lumi-prose.compact .md-tx-card` in app.css. */
  card?: boolean;
}

const CARD = '.md-embed-note[data-wiki]';

/** Embed cards directly in `root` (not inside an already filled fragment). */
function ownCards(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(CARD)).filter((el) => {
    const inner = el.parentElement?.closest('.md-tx-body');
    return !inner || !root.contains(inner) || inner === root;
  });
}

function wikiName(n: TNote): string {
  return (n.path || n.id + '.md').replace(/\.md$/i, '');
}

function label(target: string, sub: string | undefined, note: TNote | null): string {
  const name = note ? (note.title?.trim() || wikiName(note).split('/').pop()!) : target;
  return sub ? (name ? `${name} › ${sub}` : sub) : name;
}

function linkAttrs(host: TranscludeHost, note: TNote | null, target: string, sub?: string): string {
  if (!host.linkable(note)) return '';
  const raw = wikiRaw({ target: note ? wikiName(note) : target, heading: sub });
  return ` href="#" data-wiki-link="${escapeHTML(raw)}"`;
}

function chip(host: TranscludeHost, kind: 'cycle' | 'depth' | 'missing' | 'limit', target: string, sub: string | undefined, note: TNote | null): string {
  const text = kind === 'missing'
    ? fmt(tl.embed.missing, { target: target + (sub ? '#' + sub : '') })
    : kind === 'limit' ? label(target, sub, note) : `⟲ ${label(target, sub, note)}`;
  const attrs = linkAttrs(host, kind === 'missing' && !note ? null : note, target, sub);
  const tag = attrs ? 'a' : 'span';
  return `<${tag} class="md-tx-chip" data-tx-state="${kind}"${attrs}>${escapeHTML(text)}</${tag}>`;
}

/**
 * Fill every note embed in `root`. `self` is the note being rendered
 * (target `''` and the cycle chain start). Safe to call again: cards
 * are re-filled, which is how live updates land.
 */
export async function transclude(root: HTMLElement, host: TranscludeHost, self: TNote | null, opts: TranscludeOptions = {}): Promise<void> {
  const budget = opts.budget ?? new TransclusionBudget();
  const depth = opts.depth ?? 1;
  const chain = opts.chain ?? [chainKey(self?.path ?? '', '')];
  const cards = ownCards(root);
  if (!cards.length) return;

  // Resolve every card first and prefetch the bodies in parallel.
  const plans = cards.map((el) => {
    const target = el.dataset.wiki ?? '';
    const sub = el.dataset.wikiHeading || undefined;
    const note = target ? host.resolve(target, self) : self;
    return { el, target, sub, note, body: note ? host.load(note).catch(() => null) : Promise.resolve(null) };
  });

  for (const p of plans) {
    const key = chainKey(p.note?.path ?? p.target.toLowerCase(), p.sub);
    const st = budget.check(depth, chain, key);
    if (st) {
      fill(p.el, chip(host, st, p.target, p.sub, p.note), st);
      continue;
    }
    budget.take();
    const body = await p.body;
    if (!p.el.isConnected) continue;
    const frag = body == null ? null : fragment(body, p.sub);
    if (!p.note || frag === null) {
      fill(p.el, chip(host, 'missing', p.target, p.sub, p.note), 'missing');
      continue;
    }
    const head = `<a class="md-tx-head"${linkAttrs(host, p.note, p.target, p.sub) || ''}><span class="md-tx-src">${escapeHTML(label(p.target, p.sub, p.note))}</span></a>`;
    if (opts.compact && depth === 1) {
      // One small linked line, a two-line excerpt and a quiet chevron that
      // expands the fragment in place (never the target's `# Title`).
      const rest = p.sub ? frag : withoutTitle(frag);
      const ex = embedExcerpt(rest);
      const inner = rest ? blocksToHTML(renderBlocks(rest)) : '';
      const sum = `<summary class="md-tx-sum"><span class="md-tx-line">${head}<span class="md-tx-chev" aria-hidden="true"></span></span>${ex ? `<span class="md-tx-ex">${escapeHTML(ex)}</span>` : ''}</summary>`;
      fill(p.el, `<details class="md-tx md-tx-compact" data-tx-state="ok">${sum}<div class="md-tx-body">${inner}</div></details>`, 'ok');
    } else if (opts.card && depth === 1) {
      const inner = frag ? blocksToHTML(renderBlocks(frag)) : '';
      const link = linkAttrs(host, p.note, p.target, p.sub);
      const open = link ? `<a class="md-tx-open"${link}>${escapeHTML(tl.embed.open)}</a>` : '';
      fill(p.el, `<div class="md-tx md-tx-card" data-tx-state="ok"><div class="md-tx-top">${head}${open}</div><div class="md-tx-body">${inner}</div></div>`, 'ok');
    } else {
      const inner = frag ? blocksToHTML(renderBlocks(frag)) : '';
      fill(p.el, `<div class="md-tx" data-tx-state="ok">${head}<div class="md-tx-body">${inner}</div></div>`, 'ok');
    }
    const bodyEl = p.el.querySelector<HTMLElement>(':scope > .md-tx > .md-tx-body');
    if (!bodyEl) continue;
    opts.enhance?.(bodyEl);
    if (bodyEl.querySelector(CARD)) {
      await transclude(bodyEl, host, p.note, { ...opts, budget, depth: depth + 1, chain: [...chain, key] });
    }
  }
}

const filled = new WeakMap<HTMLElement, string>();

/** Replace a card's content (only when it changed: no flicker on re-runs). */
function fill(el: HTMLElement, html: string, state: string): void {
  if (filled.get(el) !== html) {
    filled.set(el, html);
    el.innerHTML = html;
  }
  el.dataset.tx = state;
  el.classList.add('md-embed-tx');
}
