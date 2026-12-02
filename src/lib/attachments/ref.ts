// Attachments (ATTACHMENTS.md v1): the renderers' half, the reference
// test and the lazy hydrate pass. Kept apart from host.ts (the open
// book's file host and "files changed" signal) so the markdown renderer,
// which the public reader shares, never loads the registry eagerly.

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
