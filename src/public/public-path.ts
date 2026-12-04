// The /p/ route's path helpers, kept apart from public-api.ts so the
// entry chunk (main.ts) does not pull the reader's catalog in.

const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,62})$/i;

/** `/p/<slug>` or `/p/<slug>/n/<note id>` → parts, else null. */
export function parsePublicPath(pathname: string): { slug: string; noteID: string | null } | null {
  const m = /^\/p\/([^/]+)(?:\/n\/([^/]+))?\/?$/.exec(pathname);
  if (!m) return null;
  let slug: string;
  let note: string | null = null;
  try {
    slug = decodeURIComponent(m[1]);
    if (m[2]) note = decodeURIComponent(m[2]);
  } catch {
    return null;
  }
  if (!SLUG.test(slug)) return null;
  if (note != null && (note.length > 300 || /[/\\]/.test(note))) return null;
  return { slug, noteID: note };
}

export function publicNotePath(slug: string, noteID: string): string {
  return `/p/${encodeURIComponent(slug)}/n/${encodeURIComponent(noteID)}`;
}

/** The server that serves this page's public books: the build's
 *  default server, else this origin. Never taken from the URL (a link
 *  must not make this origin display another server's content). */
export function publicServer(defaultServer: string | null, origin: string): string {
  return (defaultServer || origin).replace(/\/+$/, '');
}
