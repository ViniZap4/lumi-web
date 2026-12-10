// Internal link kind icons (SPEC-CORES-TIPOS §8): the icon of the link's
// target before its text, in the reader, split preview, hover card,
// Kanban cards, canvas nodes and transcluded fragments (one DOM pass) and
// in Live Preview (live-preview.ts asks `decide`). Resolution reuses the
// shared link resolver over the book's note list, memoised per (folder of
// the linking note, target) per list; then one kind-index lookup. No file
// read, network request or frontmatter parse per link.

import { kinds } from './kind-index.svelte.ts';
import { linkIcon, type KindMeta, type LinkIcon, type LinkResolution } from './kindstyle.ts';
import { coreIcon, loadMoreIcons, type IconDef, type IconId } from './icons.ts';
import { iconLabel } from './icon-labels.ts';
import { findNoteByHref } from './links.ts';
import { wikiDetail } from './link-open.ts';
import { decodeTarget, joinPath, linkTargetPath } from './link-resolve.ts';
import { toneVar } from './tones.ts';
import type { NoteSummary } from './types.ts';
import type { TranscludeHost, TNote } from './transclusion/transclude.ts';
import { editorSettings } from './editor-settings.svelte.ts';

export interface LinkKindSettings {
  linkKindIcons: boolean;
  kindTones: boolean;
}

export type LinkKind = LinkIcon & { label: string };

type Res = (LinkResolution & { is_dir?: boolean; meta?: KindMeta | null }) | null;

const NOTE_EXT = /\.(md|markdown|mdown|txt|canvas)$/i;
const HAS_EXT = /\.[^./]+$/;
const nfc = (s: string): string => (s ?? '').normalize('NFC').replace(/^\/+/, '');
const dirOf = (p: string): string => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');

let memoList: readonly unknown[] | null = null;
let memoRev = -1;
const memo = new Map<string, Res>();
const folderSets = new WeakMap<readonly unknown[], Set<string>>();

function folderSet(list: readonly NoteSummary[]): Set<string> {
  let s = folderSets.get(list);
  if (s) return s;
  s = new Set();
  for (const n of list) {
    const parts = nfc(n.path || '').split('/');
    for (let i = 1; i < parts.length; i++) s.add(parts.slice(0, i).join('/'));
  }
  folderSets.set(list, s);
  return s;
}

/** The note DTO `meta` (§3.1, CT3 servers), when the list carries it. */
const metaOf = (n: NoteSummary): { meta?: KindMeta | null } => {
  const m = (n as NoteSummary & { meta?: KindMeta | null }).meta;
  return m !== undefined ? { meta: m } : {};
};

function resolveUncached(notes: readonly NoteSummary[], fromPath: string, raw: string, wiki: boolean): Res {
  if (wiki) {
    const d = wikiDetail(notes, raw, fromPath);
    if (d.note) return { path: d.note.path || d.note.id + '.md', ...metaOf(d.note), ...(d.ambiguous && d.ambiguous.length > 1 ? { ambiguous: true } : {}) };
    // A hand-typed `[[foto.png]]`: an attachment, by its extension.
    const name = decodeTarget(linkTargetPath(raw));
    return HAS_EXT.test(name) && !NOTE_EXT.test(name) ? { path: name } : null;
  }
  const n = findNoteByHref(notes, fromPath, raw);
  if (n) return { path: n.path || n.id + '.md', ...metaOf(n) };
  const h = decodeTarget(raw.trim().replace(/^<|>$/g, '').replace(/[?#].*$/, ''));
  if (!h) return null;
  const path = nfc(h.startsWith('/') ? joinPath('', h) : joinPath(dirOf(nfc(fromPath)), h));
  if (!path) return null;
  if (folderSet(notes).has(path)) return { path, is_dir: true };
  if (h.endsWith('/')) return null;
  return HAS_EXT.test(path) && !NOTE_EXT.test(path) ? { path } : null;
}

/** Where a link goes (memoised per list and kind-index version). */
export function resolveLink(notes: readonly NoteSummary[], fromPath: string, raw: string, wiki: boolean): Res {
  if (memoList !== notes || memoRev !== kinds.rev) {
    memo.clear();
    memoList = notes;
    memoRev = kinds.rev;
  }
  const key = `${wiki ? 'w' : 'm'}\u0000${dirOf(fromPath)}\u0000${raw}`;
  const hit = memo.get(key);
  if (hit !== undefined) return hit;
  const r = resolveUncached(notes, fromPath, raw, wiki);
  if (memo.size > 4000) memo.clear();
  memo.set(key, r);
  return r;
}

/** The icon a link leads with (null: none). */
export function decide(vaultID: string | null | undefined, notes: readonly NoteSummary[], fromPath: string, raw: string, wiki: boolean, s: LinkKindSettings): LinkKind | null {
  if (!s.linkKindIcons || !vaultID || !notes.length) return null;
  const target = wiki ? linkTargetPath(raw) : raw;
  // `[[#Título]]` names the note it is written in.
  if (wiki && !target.trim()) return null;
  const r = resolveLink(notes, fromPath, raw, wiki);
  const out = linkIcon(wiki ? { t: 'wikilink', target } : { t: 'link', href: raw }, nfc(fromPath), r, (res) => {
    const x = res as NonNullable<Res>;
    return kinds.styleOf(vaultID, x.path, !!x.is_dir, x.meta);
  }, { kind_tones: s.kindTones });
  return out ? { ...out, label: iconLabel(out.icon) } : null;
}

// ---- drawing ----------------------------------------------------------------

const SVG = 'http://www.w3.org/2000/svg';
let more: Partial<Record<IconId, IconDef>> | null = null;

function fillGlyph(svg: SVGSVGElement, id: IconId): void {
  const d = coreIcon(id) ?? more?.[id] ?? null;
  if (!d) {
    void loadMoreIcons().then((m) => {
      more = m;
      if (svg.isConnected && svg.dataset.icon === id) fillGlyph(svg, id);
    });
    return;
  }
  svg.replaceChildren();
  const p = document.createElementNS(SVG, 'path');
  p.setAttribute('d', d.path);
  p.setAttribute('fill', d.fill ? 'currentColor' : 'none');
  if (d.fill) p.setAttribute('fill-opacity', '0.18');
  p.setAttribute('stroke', 'currentColor');
  p.setAttribute('stroke-width', '1.3');
  p.setAttribute('stroke-linejoin', 'round');
  p.setAttribute('stroke-linecap', 'round');
  if (d.dash) p.setAttribute('stroke-dasharray', '2 1.6');
  svg.appendChild(p);
}

/** The icon element: a fixed 14 px box from the first paint; a later
 *  kind upgrade swaps only the glyph and colour. */
export function iconElement(k: LinkKind, svg?: SVGSVGElement): SVGSVGElement {
  const el = svg ?? (document.createElementNS(SVG, 'svg') as SVGSVGElement);
  el.setAttribute('class', 'lk-ic' + (k.tone.endsWith('-strong') ? ' lk-strong' : ''));
  el.setAttribute('viewBox', '0 0 16 16');
  el.setAttribute('width', '14');
  el.setAttribute('height', '14');
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', k.label);
  const c = k.tone === 'link' ? null : toneVar(k.tone);
  if (c) el.style.color = c;
  else el.style.removeProperty('color');
  if (el.dataset.icon !== k.icon || !el.firstChild) {
    el.dataset.icon = k.icon;
    fillGlyph(el, k.icon);
  }
  return el;
}

/** Links a DOM pass looks at (rendered by lib/markdown.ts). */
const LINKS = 'a.md-wikilink[data-wiki-link], a[href]:not([href^="#"]):not(.md-embed-link):not(.md-embed-file)';

export interface DecorateCtx {
  vaultID: string | null | undefined;
  notes: readonly NoteSummary[];
  fromPath: string;
  settings: LinkKindSettings;
}

/** Adds (or updates, or removes) the kind icon of every internal link
 *  under `root`. Idempotent: safe to re-run after a re-render. */
export function decorateLinks(root: ParentNode, ctx: DecorateCtx): void {
  const links = root.querySelectorAll<HTMLAnchorElement>(LINKS);
  for (const a of links) {
    if (a.closest('code, pre, .md-code')) continue;
    const wiki = a.classList.contains('md-wikilink');
    const raw = wiki ? (a.getAttribute('data-wiki-link') ?? '') : (a.getAttribute('href') ?? '');
    const imageOnly = !(a.textContent ?? '').trim() && !!a.querySelector('img, svg:not(.lk-ic)');
    const k = imageOnly ? null : decide(ctx.vaultID, ctx.notes, ctx.fromPath, raw, wiki, ctx.settings);
    const cur = a.firstElementChild instanceof SVGSVGElement && a.firstElementChild.classList.contains('lk-ic') ? a.firstElementChild : null;
    if (!k) {
      cur?.remove();
      a.classList.remove('md-lk', 'md-link-unresolved');
      continue;
    }
    const el = iconElement(k, cur ?? undefined);
    if (!cur) a.prepend(el);
    a.classList.add('md-lk');
    a.classList.toggle('md-link-unresolved', k.style === 'unresolved');
  }
}

/** The current settings (Configurações → Aparência). */
export function linkKindSettings(): LinkKindSettings {
  const s = editorSettings.value;
  return { linkKindIcons: s.linkKindIcons, kindTones: s.kindTones };
}

/** Reads what link icons depend on (the kind index and the settings), so
 *  a caller's effect re-decorates when any of them changes. */
export function trackLinkKinds(): void {
  void kinds.rev;
  void editorSettings.value.linkKindIcons;
  void editorSettings.value.kindTones;
}

/** decorateLinks over the book a transclusion host resolves in. */
export function decorateHostLinks(root: ParentNode, host: TranscludeHost | undefined, from: TNote | null): void {
  const c = host?.linkCtx?.(from);
  if (c) decorateLinks(root, { ...c, settings: linkKindSettings() });
  else if (root.querySelector('svg.lk-ic')) decorateLinks(root, { vaultID: null, notes: [], fromPath: '', settings: { linkKindIcons: false, kindTones: false } });
}
