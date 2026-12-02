// Attachments (ATTACHMENTS.md v1): the small, eager half. Binary files
// live in the book directory outside the CRDT and are served by
// `GET /api/vaults/:vault/files/*path` with the session header, so an
// `<img src>` can never load them (no token, CSP img-src 'self' data:
// blob:). The renderer parks local sources in `data-lumi-src`; the lazy
// hydrate pass (hydrate.ts) resolves them against the book's file list
// and swaps in blob: URLs. This module only holds the open book's host
// and the "files changed" signal, so the feed can poke it without
// loading the store chunk.

export interface FileHost {
  /** The open book (null: none, e.g. the anonymous public reader). */
  vaultID(): string | null;
  /** Path of the note shown when an element has no `[data-note-path]` ancestor. */
  notePath(): string;
}

let host: FileHost | null = null;
const stale = new Set<string>();
const listeners = new Set<(vaultID: string) => void>();

export function setFileHost(h: FileHost | null): void {
  host = h;
}

export function fileHost(): FileHost | null {
  return host;
}

const stalePaths = new Map<string, Set<string>>();

/** The book's files changed (`/changes` file entries, an upload): the
 *  next lookup refetches the list; elements showing one of `paths`
 *  (put again or deleted) lose their blob so the next pass reloads them;
 *  listeners re-run the passes. */
export function filesChanged(vaultID: string, paths: readonly string[] = []): void {
  stale.add(vaultID);
  if (paths.length) {
    const set = stalePaths.get(vaultID) ?? new Set<string>();
    for (const p of paths) set.add(p.normalize('NFC'));
    stalePaths.set(vaultID, set);
    if (typeof document !== 'undefined' && host?.vaultID() === vaultID) {
      for (const el of Array.from(document.querySelectorAll<HTMLElement>('[data-lumi-path][data-lumi-state="ok"]'))) {
        if (set.has((el.dataset.lumiPath ?? '').normalize('NFC'))) delete el.dataset.lumiState;
      }
    }
  }
  for (const fn of listeners) {
    try {
      fn(vaultID);
    } catch {
      // a listener never breaks the others
    }
  }
}

/** Paths changed since the last call (the store drops their blobs). */
export function takeStalePaths(vaultID: string): Set<string> | null {
  const s = stalePaths.get(vaultID) ?? null;
  stalePaths.delete(vaultID);
  return s;
}

/** True once per `filesChanged` (the store drops its cached list). */
export function takeStale(vaultID: string): boolean {
  return stale.delete(vaultID);
}

export function onFilesChanged(fn: (vaultID: string) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

const SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i;

/** A book-relative file reference (`foto.png`, `img/a%20b.png`, `/x.pdf`):
 *  no scheme, not protocol-relative, not a pure `#fragment`. */
export function isLocalFileRef(raw: string | null | undefined): boolean {
  const s = (raw ?? '').trim();
  if (!s || s.startsWith('#') || s.startsWith('//') || SCHEME_RE.test(s)) return false;
  return !/[\u0000-\u001f\u007f]/.test(s);
}

let hydrateMod: Promise<typeof import('./hydrate.ts')> | null = null;

/** Resolve and load every parked `data-lumi-src` under `root` (lazy chunk). */
export function hydrateAttachments(root: ParentNode): void {
  hydrateMod ??= import('./hydrate.ts');
  void hydrateMod.then((m) => m.hydrateFiles(root)).catch(() => undefined);
}
