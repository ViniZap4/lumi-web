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

/** The book's files changed (feed head moved, an upload): the next
 *  lookup refetches the list and listeners re-run the hydrate pass. */
export function filesChanged(vaultID: string): void {
  stale.add(vaultID);
  for (const fn of listeners) {
    try {
      fn(vaultID);
    } catch {
      // a listener never breaks the others
    }
  }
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
