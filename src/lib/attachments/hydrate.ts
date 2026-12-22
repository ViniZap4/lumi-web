// DOM pass over rendered markdown / Live widgets (lazy chunk): every
// element the renderer parked with `data-lumi-src` (img, video, audio,
// the PDF file card) is resolved against the book's files and given a
// blob: URL. Anything that cannot load becomes a calm "missing" chip
// with the file name, never a broken-image icon. Idempotent: elements
// already loaded or loading are skipped; missing chips keep their
// `data-lumi-src`, so a later pass (files changed) retries them.

import { fileHost, vaultForElement } from './host.ts';
import { fileStore, type FileStore, FileError } from './store.ts';
import { decodeTarget, linkTargetPath } from '../link-resolve.ts';
import { fmt } from '../i18n/core.svelte.ts';
import te from '../i18n/catalog/editor.ts';

const PENDING = '[data-lumi-src]:not([data-lumi-state="ok"]):not([data-lumi-state="loading"])';

export interface HydrateDeps {
  store?: FileStore;
  vaultID?: string | null;
  notePath?: string;
}

/** Display name of a reference: decoded file name. */
export function fileLabel(raw: string): string {
  const p = decodeTarget(linkTargetPath(raw));
  return p.slice(p.lastIndexOf('/') + 1) || p;
}

export function hydrateFiles(root: ParentNode, deps: HydrateDeps = {}): Promise<void> {
  const els = Array.from(root.querySelectorAll<HTMLElement>(PENDING));
  if (!els.length) return Promise.resolve();
  const store = deps.store ?? fileStore();
  // Each element in its own book: a cross-book pane's files come from
  // that book (SPEC-PARTE2 §3.1), never the open one.
  return Promise.all(els.map((el) => one(el, store, deps.vaultID !== undefined ? deps.vaultID : vaultForElement(el), deps.notePath ?? null))).then(() => undefined);
}

async function one(el: HTMLElement, store: FileStore, vaultID: string | null, notePath: string | null): Promise<void> {
  const raw = el.dataset.lumiSrc ?? '';
  if (!vaultID) {
    // No book (the anonymous public reader): files are not carried (v1).
    missing(el, raw, 'indisponível');
    return;
  }
  el.dataset.lumiState = 'loading';
  const from = notePath ?? el.closest<HTMLElement>('[data-note-path]')?.dataset.notePath ?? fileHost()?.notePath() ?? '';
  try {
    const file = await store.resolve(vaultID, from, raw);
    if (!file) {
      missing(el, raw, te.files.notFound);
      return;
    }
    apply(el, await store.url(vaultID, file), file.path);
  } catch (e) {
    const status = (e as { status?: unknown } | null)?.status;
    missing(el, raw, status === 0 ? te.files.offline : e instanceof FileError ? e.message : te.files.unavailable);
  }
}

/** The element each chip stands for. Never written into the page: a chip's
 *  attributes may come from a note. */
const originals = new WeakMap<Element, HTMLElement>();

/** Attributes a chip shows of the element it stands for, for a chip that
 *  is only a copy (cached, cloned or put back as text). */
const KEPT = ['alt', 'title', 'aria-label', 'width', 'height', 'loading', 'decoding', 'preload', 'data-zoom'];

/** A plain element for a chip whose original is not known: a file element
 *  with the attributes above, or a link with the file's name as text. */
function rebuilt(chip: HTMLElement): HTMLElement {
  const tag = /^(?:a|video|audio|source)$/.test(chip.dataset.lumiTag ?? '') ? chip.dataset.lumiTag! : 'img';
  const fresh = chip.ownerDocument.createElement(tag);
  const raw = chip.dataset.lumiSrc ?? '';
  for (const name of KEPT) {
    const v = chip.getAttribute('data-lumi-orig-' + name);
    if (v != null) fresh.setAttribute(name, v);
  }
  fresh.dataset.lumiSrc = raw;
  if (tag === 'a') {
    fresh.className = 'md-embed-file';
    fresh.textContent = fileLabel(raw) || raw;
  }
  if (tag === 'video' || tag === 'audio') (fresh as HTMLMediaElement).controls = true;
  return fresh;
}

function apply(el: HTMLElement, url: string, path: string): void {
  let target = el;
  if (el.classList.contains('md-file-missing')) {
    // A chip from an earlier pass: put the original element back.
    const fresh = originals.get(el) ?? rebuilt(el);
    el.replaceWith(fresh);
    target = fresh;
  }
  const tag = target.tagName.toLowerCase();
  if (tag === 'a') {
    const a = target as HTMLAnchorElement;
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.dataset.lumiPath = path;
  } else if (tag === 'img' || tag === 'video' || tag === 'audio' || tag === 'source') {
    target.setAttribute('src', url);
    target.dataset.lumiPath = path;
  }
  target.dataset.lumiState = 'ok';
}

/** Swap the element for a chip (keeps what is needed to restore it). */
function missing(el: HTMLElement, raw: string, why: string): void {
  const doc = el.ownerDocument;
  const name = fileLabel(raw) || raw;
  if (el.classList.contains('md-file-missing')) {
    el.dataset.lumiState = 'missing';
    const reason = el.querySelector('.md-file-missing-why');
    if (reason) reason.textContent = why;
    return;
  }
  const chip = doc.createElement('span');
  chip.className = 'md-file-missing';
  chip.dataset.lumiSrc = raw;
  chip.dataset.lumiState = 'missing';
  chip.dataset.lumiTag = el.tagName.toLowerCase();
  for (const a of KEPT) {
    const v = el.getAttribute(a);
    if (v != null) chip.setAttribute('data-lumi-orig-' + a, v);
  }
  chip.setAttribute('role', 'img');
  chip.setAttribute('aria-label', fmt(te.files.chipLabel, { why, name }));
  chip.title = raw;
  const icon = doc.createElement('span');
  icon.className = 'md-file-missing-icon';
  icon.setAttribute('aria-hidden', 'true');
  icon.textContent = '⧉';
  const label = doc.createElement('span');
  label.className = 'md-file-missing-name';
  label.textContent = name;
  const reason = doc.createElement('span');
  reason.className = 'md-file-missing-why';
  reason.textContent = why;
  chip.append(icon, label, reason);
  originals.set(chip, el);
  el.replaceWith(chip);
}
