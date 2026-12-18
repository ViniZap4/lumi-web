// DOM -> LFM render tree (docs/SPEC-LFM.md §5) for the web renderer.
//
// Maps what lib/markdown.ts actually emits (sanitised HTML blocks) back
// onto the normalised render tree the shared vectors pin, so the vectors
// test the real renderer output and not a parallel parser (the LFM suite
// drives it through test/lfm-adapter.ts). Reading mode (SPEC-LEITURA §3)
// runs it over the live reader DOM and keeps, for every tree block, the
// DOM element it came from (`SRC`), which is how the pacer finds a token
// on screen. The mapping is structural only: anything the HTML cannot
// express (a callout's raw kind, a YouTube URL before it became an
// iframe) is left out of the tree by the spec itself.
//
// Needs a DOM. Lazy chunk only (reading).

import { dimFromAttr } from '@lumi/lfm/embed-params';

export type Inline = Record<string, unknown> & { t: string };
export type Block = Record<string, unknown> & { t: string };
export interface DocTree {
  t: 'doc';
  frontmatter: string | null;
  c: Block[];
}

/** Where a tree block came from in the DOM: its element, and for a run of
 *  bare inline nodes the first node of the run. */
export interface BlockSource {
  el: Element;
  from?: Node;
}
export const SRC = new WeakMap<object, BlockSource>();
/** Clone -> original for the list-item clones (so `SRC` points at live nodes). */
const ORIG = new WeakMap<Node, Node>();

function mapClone(copy: Node, orig: Node): void {
  ORIG.set(copy, orig);
  const a = copy.childNodes;
  const b = orig.childNodes;
  for (let i = 0; i < a.length && i < b.length; i++) mapClone(a[i]!, b[i]!);
}

/** The tree of a rendered note body: every `.md-b` wrapper of the reader
 *  (lib/markdown.ts blocks), in order. */
export function liveRenderTree(root: ParentNode): DocTree {
  const c: Block[] = [];
  for (const w of Array.from(root.querySelectorAll(':scope > .md-b'))) c.push(...blocks(Array.from(w.childNodes), w));
  return { t: 'doc', frontmatter: null, c };
}

/** The tree of an HTML fragment already in the DOM (vector tests). */
export function treeOfNodes(nodes: Node[]): Block[] {
  return blocks(nodes);
}

const BLOCK_TAGS = new Set([
  'P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'BLOCKQUOTE', 'PRE', 'TABLE', 'HR', 'DIV', 'DETAILS', 'SECTION', 'IFRAME',
]);

function blocks(nodes: Node[], host?: Element): Block[] {
  const out: Block[] = [];
  let pending: Node[] = [];
  const flush = () => {
    if (!pending.length) return;
    const first = pending[0]!;
    const c = inlines(pending);
    pending = [];
    if (c.length) {
      const b: Block = { t: 'para', c };
      const parent = (ORIG.get(first) ?? first).parentElement ?? host;
      if (parent) SRC.set(b, { el: parent, from: ORIG.get(first) ?? first });
      out.push(b);
    }
  };
  for (const n of nodes) {
    if (n.nodeType === 1 && BLOCK_TAGS.has((n as Element).tagName)) {
      flush();
      const b = block(n as Element);
      if (b) {
        SRC.set(b, { el: (ORIG.get(n) ?? n) as Element });
        out.push(b);
      }
    } else if (n.nodeType === 1 || n.nodeType === 3) {
      pending.push(n);
    }
  }
  flush();
  return out;
}

/** Block id (LFM 1.2 §3.16): `data-block` on the element or its wrapper. */
function block(el: Element): Block | null {
  const b = blockOf(el);
  const id = el.getAttribute('data-block');
  if (b && id && ['para', 'quote', 'callout', 'list', 'table', 'code'].includes(String(b.t))) b.id = id;
  return b;
}

function blockOf(el: Element): Block | null {
  const tag = el.tagName;
  if (/^H[1-6]$/.test(tag)) {
    const copy = el.cloneNode(true) as Element;
    copy.querySelectorAll('a.md-anchor').forEach((a) => a.remove());
    return { t: 'heading', level: Number(tag[1]), c: inlines(Array.from(copy.childNodes)) };
  }
  if (tag === 'P') {
    const kids = Array.from(el.childNodes).filter((n) => !(n.nodeType === 3 && !(n.textContent ?? '').trim()));
    if (kids.length === 1 && kids[0].nodeType === 1) {
      const k = kids[0] as Element;
      if (k.tagName === 'IMG' || (k.tagName === 'SPAN' && k.classList.contains('md-figure'))) {
        const img = inline(k)[0];
        return { ...img, t: 'embed', kind: 'image' };
      }
      if (k.tagName === 'IFRAME') return iframe(k);
    }
    const c = inlines(Array.from(el.childNodes));
    return c.length ? { t: 'para', c } : null;
  }
  if (tag === 'HR') return { t: 'hr' };
  if (tag === 'BLOCKQUOTE') return { t: 'quote', c: blocks(Array.from(el.childNodes)) };
  if (tag === 'UL' || tag === 'OL') return list(el);
  if (tag === 'PRE') return { t: 'code', lang: '', text: el.textContent ?? '' };
  if (tag === 'TABLE') return table(el);
  if (tag === 'IFRAME') return iframe(el);
  if (tag === 'SECTION' && el.classList.contains('md-footnotes')) return footnotes(el);
  if (el.classList.contains('md-callout')) return callout(el);
  if (tag === 'DIV') {
    if (el.classList.contains('md-embed')) return embed(el);
    if (el.classList.contains('md-code')) {
      return { t: 'code', lang: el.getAttribute('data-lang') ?? '', text: el.querySelector('code')?.textContent ?? '' };
    }
    if (el.classList.contains('md-math')) return { t: 'code', lang: 'math', text: el.querySelector('code')?.textContent ?? '' };
    if (el.classList.contains('md-mermaid')) return { t: 'code', lang: 'mermaid', text: el.querySelector('code')?.textContent ?? '' };
    if (el.classList.contains('md-table')) {
      const t = el.querySelector('table');
      return t ? table(t) : null;
    }
  }
  return { t: 'html' };
}

/** `data-w` / `data-h` → the tree's width / height (LFM 1.1 §3.14). */
function sizes(el: Element, out: Record<string, unknown>): void {
  const w = dimFromAttr(el.getAttribute('data-w'));
  const h = dimFromAttr(el.getAttribute('data-h'));
  if (w) out.width = w;
  if (h) out.height = h;
}

/** A block embed (`div.md-embed`, lib/markdown.ts embedHTML). */
function embed(el: Element): Block {
  const kind = el.getAttribute('data-kind') ?? 'image';
  let out: Block;
  if (kind === 'youtube' || kind === 'vimeo') {
    const f = el.querySelector('iframe');
    out = f ? iframe(f) : { t: 'html' };
  } else if (kind === 'note') {
    out = { t: 'embed', kind, target: el.getAttribute('data-wiki') ?? '' };
    const h = el.getAttribute('data-wiki-heading');
    const a = el.getAttribute('data-wiki-alias');
    if (h) out.heading = h;
    if (a) out.alias = a;
  } else if (kind === 'image') {
    const img = el.querySelector('img, .md-remote-img');
    out = { ...(img ? inline(img)[0] : {}), t: 'embed', kind };
  } else {
    const media = el.querySelector('video, audio, a[href], a[data-lumi-src]');
    out = { t: 'embed', kind, src: media?.getAttribute('data-lumi-src') ?? media?.getAttribute('src') ?? media?.getAttribute('href') ?? '', alt: el.getAttribute('data-alt') ?? '' };
    const title = el.getAttribute('data-title');
    if (title) out.title = title;
  }
  sizes(el, out);
  const align = /\bmd-align-(left|center|right)\b/.exec(el.className);
  if (align) out.align = align[1];
  return out;
}

function iframe(el: Element): Block {
  const src = el.getAttribute('src') ?? '';
  let m = /youtube-nocookie\.com\/embed\/([^?/#]+)/.exec(src);
  if (m) return { t: 'embed', kind: 'youtube', id: decodeURIComponent(m[1]) };
  m = /player\.vimeo\.com\/video\/([^?/#]+)/.exec(src);
  if (m) return { t: 'embed', kind: 'vimeo', id: decodeURIComponent(m[1]) };
  return { t: 'html' };
}

function list(el: Element): Block {
  const ordered = el.tagName === 'OL';
  const lis = Array.from(el.children).filter((c) => c.tagName === 'LI');
  const tight = !lis.some((li) => Array.from(li.children).some((c) => c.tagName === 'P'));
  const items = lis.map((li) => {
    const copy = li.cloneNode(true) as Element;
    mapClone(copy, li);
    // The task checkbox is a direct child of the <li> (tight list) or
    // of its first <p> (loose list), never a nested item's.
    const first = copy.firstElementChild;
    const box = [copy, first?.tagName === 'P' ? first : null]
      .flatMap((p) => (p ? Array.from(p.children) : []))
      .find((c) => (c.tagName === 'INPUT' && c.getAttribute('type') === 'checkbox') || (c.tagName === 'SPAN' && c.classList.contains('md-task')));
    const item: Block = { t: 'item', c: [] };
    if (box) {
      // NON_TASK markers render as a bullet span: no `checked` (LFM 1.3).
      if (box.tagName === 'INPUT') item.checked = box.hasAttribute('checked');
      const cp = li.getAttribute('data-st-cp');
      if (cp) item.status = String.fromCharCode(Number(cp));
      const mod = li.getAttribute('data-mod');
      if (mod) item.modifier = mod;
      const next = box.nextSibling;
      box.remove();
      if (next && next.nodeType === 3) next.textContent = (next.textContent ?? '').replace(/^[ \t]+/, '');
    }
    item.c = blocks(Array.from(copy.childNodes), li);
    SRC.set(item, { el: li });
    const id = li.getAttribute('data-block');
    if (id) item.id = id;
    return item;
  });
  const out: Block = { t: 'list', ordered, tight, items };
  if (ordered) out.start = Number(el.getAttribute('start') ?? '1');
  return out;
}

function table(el: Element): Block {
  const head = Array.from(el.querySelectorAll('thead tr:first-child > th'));
  const align = head.map((th) => {
    const a = (th.getAttribute('align') ?? (th as HTMLElement).style?.textAlign ?? '').toLowerCase();
    return a === 'left' || a === 'center' || a === 'right' ? a : 'none';
  });
  const rows = Array.from(el.querySelectorAll('tbody > tr')).map((tr) =>
    Array.from(tr.children).map((td) => inlines(Array.from(td.childNodes))),
  );
  return { t: 'table', align, head: head.map((th) => inlines(Array.from(th.childNodes))), rows };
}

function callout(el: Element): Block {
  const kind = el.getAttribute('data-callout') ?? 'note';
  const fold = el.tagName === 'DETAILS' ? (el.hasAttribute('open') ? 'open' : 'closed') : 'none';
  const titleEl = el.querySelector(':scope > .md-callout-title');
  const bodyEl = el.querySelector(':scope > .md-callout-body');
  return {
    t: 'callout',
    kind,
    fold,
    title: titleEl ? inlines(Array.from(titleEl.childNodes)) : [],
    c: bodyEl ? blocks(Array.from(bodyEl.childNodes)) : [],
  };
}

function footnotes(el: Element): Block {
  const items = Array.from(el.querySelectorAll('ol > li')).map((li, i) => {
    const copy = li.cloneNode(true) as Element;
    copy.querySelectorAll('a.md-fn-back').forEach((a) => a.remove());
    return { id: (li.getAttribute('id') ?? '').replace(/^fn-/, ''), n: i + 1, c: inlines(Array.from(copy.childNodes)) };
  });
  return { t: 'footnotes', items };
}

// ── inline ─────────────────────────────────────────────────────────────

/** Inline nodes, adjacent text merged, outer whitespace trimmed. */
function inlines(nodes: Node[], trim = true): Inline[] {
  const raw = nodes.flatMap((n) => inline(n));
  const merged = mergeText(raw);
  if (trim) trimEdges(merged);
  return merged.filter((n) => !(n.t === 'text' && n.v === ''));
}

function mergeText(list: Inline[]): Inline[] {
  const out: Inline[] = [];
  for (const n of list) {
    const last = out[out.length - 1];
    if (n.t === 'text' && last?.t === 'text') last.v = String(last.v) + String(n.v);
    else out.push(n.t === 'text' ? { ...n } : n);
  }
  return out;
}

function trimEdges(list: Inline[]): void {
  // Leading/trailing whitespace of a paragraph is not content, and the
  // HTML serialiser's "\n" between a <br> and the next line is not
  // either: strip it at the edges and around breaks.
  for (let i = 0; i < list.length; i++) {
    const n = list[i];
    if (n.t !== 'text') continue;
    let v = String(n.v);
    if (i === 0 || list[i - 1].t === 'br') v = v.replace(/^[ \t\n]+/, '');
    if (i === list.length - 1 || list[i + 1].t === 'br') v = v.replace(/[ \t\n]+$/, '');
    n.v = v;
  }
}

function inline(n: Node): Inline[] {
  if (n.nodeType === 3) return [{ t: 'text', v: n.textContent ?? '' }];
  if (n.nodeType !== 1) return [];
  const el = n as Element;
  const kids = () => inlines(Array.from(el.childNodes), false);
  switch (el.tagName) {
    case 'BR':
      return [{ t: 'br' }];
    case 'STRONG':
    case 'B':
      return [{ t: 'strong', c: kids() }];
    case 'EM':
    case 'I':
      return [{ t: 'em', c: kids() }];
    case 'DEL':
    case 'S':
      return [{ t: 'del', c: kids() }];
    case 'MARK':
      return [{ t: 'mark', c: kids() }];
    case 'CODE':
      return [{ t: 'codespan', v: el.textContent ?? '' }];
    case 'KBD':
      return [{ t: 'kbd', v: el.textContent ?? '' }];
    case 'IMG': {
      if (el.hasAttribute('data-wiki')) return [wikiEmbed(el)];
      // Book files are parked in data-lumi-src (attachments, loaded via the files API).
      const out: Inline = { t: 'img', src: el.getAttribute('data-lumi-src') ?? el.getAttribute('src') ?? '', alt: el.getAttribute('alt') ?? '' };
      const title = el.getAttribute('title');
      if (title) out.title = title;
      sizes(el, out);
      return [out];
    }
    case 'SUP':
      if (el.classList.contains('md-fn-ref')) {
        const a = el.querySelector('a');
        return [{ t: 'fnref', id: (a?.getAttribute('href') ?? '').replace(/^#fn-/, ''), n: Number(a?.textContent ?? '0') }];
      }
      return Array.from(el.childNodes).flatMap(inline);
    case 'SPAN':
      if (el.classList.contains('md-tag')) return [{ t: 'tag', v: (el.textContent ?? '').replace(/^#/, '') }];
      // A date chip is presentation of its token: the tree keeps the text.
      if (el.classList.contains('md-date')) return [{ t: 'text', v: el.getAttribute('data-raw') ?? el.textContent ?? '' }];
      if (el.classList.contains('md-wiki-embed')) return [wikiEmbed(el)];
      // Click-to-load remote image placeholder (lib/remote-images.ts).
      if (el.classList.contains('md-remote-img')) return [{ t: 'img', src: el.getAttribute('data-remote-src') ?? '', alt: el.getAttribute('data-alt') ?? '' }];
      if (el.classList.contains('md-figure')) return inline(el.querySelector('img')!);
      return Array.from(el.childNodes).flatMap(inline);
    case 'A': {
      if (el.classList.contains('md-wikilink')) {
        const w: Inline = { t: 'wikilink', target: el.getAttribute('data-wiki') ?? '' };
        const h = el.getAttribute('data-wiki-heading');
        const a = el.getAttribute('data-wiki-alias');
        if (h) w.heading = h;
        if (a) w.alias = a;
        return [w];
      }
      const out: Inline = { t: 'link', href: el.getAttribute('href') ?? '', c: kids() };
      const title = el.getAttribute('title');
      if (title) out.title = title;
      return [out];
    }
    case 'INPUT':
      return [];
    default:
      // Inline HTML the profile does not name (sub, span, u…) is
      // unwrapped: its text stays, the tag does not (§3.9).
      return Array.from(el.childNodes).flatMap(inline);
  }
}

/** An inline `![[…]]` (img or chip) → `wikilink` with `embed: true`. */
function wikiEmbed(el: Element): Inline {
  const out: Inline = { t: 'wikilink', target: el.getAttribute('data-wiki') ?? '' };
  const h = el.getAttribute('data-wiki-heading');
  const a = el.getAttribute('data-wiki-alias');
  if (h) out.heading = h;
  if (a) out.alias = a;
  out.embed = true;
  sizes(el, out);
  return out;
}
