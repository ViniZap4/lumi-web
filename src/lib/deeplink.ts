// Deep links into a book / note (SPEC-PARTE2 §8, web side).
//
//   #/b/<vault>                 open the book
//   #/b/<vault>/n/<note-id>     open a note by id
//   #/b/<vault>/p/<note/path.md> open a note by its book-relative path
//   …?view=<tab>                the note view's tab: a v2 project's view
//                               `board|list|tree|cycle|roadmap|reports`
//                               (SPEC-NAVEGACAO-PROJETOS §2), a v1 sheet's
//                               tab; the old `?view=issues&display=<d>`
//                               still parses to the display.
//
// `<vault>` is the vault UUID (what `lumi open` and `lumi://` carry);
// a book's slug is accepted too. Every segment is URI-decoded and
// validated: no control characters, no `.`/`..` path segments, bounded
// lengths. Hash routing keeps the static host (nginx, Vercel) free of
// rewrites. Pure; the view does the navigation.

export interface DeepLink {
  vault: string;
  note?: string;
  path?: string;
  /** The note view's tab (`[a-z0-9-]{1,32}`). */
  view?: string;
}

const VIEW_RE = /^[a-z0-9-]{1,32}$/;
const DISPLAYS = ['list', 'board', 'tree'];

const SEG_MAX = 256;
const PATH_MAX = 1024;
const BAD = /[\u0000-\u001f\u007f]/;

function dec(s: string): string | null {
  try {
    const v = decodeURIComponent(s);
    return v && v.length <= SEG_MAX && !BAD.test(v) && !v.includes('/') ? v : null;
  } catch {
    return null;
  }
}

/** Parse `location.hash`; null when it is not a deep link (or invalid). */
export function parseDeepLink(hash: string): DeepLink | null {
  const raw = (hash ?? '').replace(/^#/, '');
  const q = raw.indexOf('?');
  const h = q < 0 ? raw : raw.slice(0, q);
  const params = q < 0 ? null : new URLSearchParams(raw.slice(q + 1));
  let view = params?.get('view') ?? null;
  const display = params?.get('display') ?? null;
  if (view === 'issues' && display) view = DISPLAYS.includes(display) ? display : 'list';
  const l = parseLink(h);
  if (l && (l.note || l.path) && view && VIEW_RE.test(view)) l.view = view;
  return l;
}

function parseLink(h: string): DeepLink | null {
  if (!h.startsWith('/b/') || h.length > PATH_MAX * 2) return null;
  const parts = h.slice(3).split('/');
  const vault = dec(parts[0] ?? '');
  if (!vault) return null;
  if (parts.length === 1 || (parts.length === 2 && parts[1] === '')) return { vault };
  const kind = parts[1];
  const rest = parts.slice(2);
  if (kind === 'n' && rest.length === 1) {
    const note = dec(rest[0]);
    return note ? { vault, note } : null;
  }
  if (kind === 'p' && rest.length >= 1) {
    const segs: string[] = [];
    for (const r of rest) {
      const s = dec(r);
      if (!s || s === '.' || s === '..') return null;
      segs.push(s);
    }
    const path = segs.join('/');
    return path.length <= PATH_MAX ? { vault, path } : null;
  }
  return null;
}

/** The code of an organization's sign-in link, `#/entrar/<code>`; null when
 *  the hash is not one. The code is not judged here. */
export function orgLinkCode(hash: string): string | null {
  return /^#\/entrar\/([^/?#]*)/.exec(hash)?.[1] ?? null;
}

export function formatDeepLink(l: DeepLink): string {
  const v = encodeURIComponent(l.vault);
  const q = l.view && VIEW_RE.test(l.view) ? `?view=${l.view}` : '';
  if (l.note) return `#/b/${v}/n/${encodeURIComponent(l.note)}${q}`;
  if (l.path) return `#/b/${v}/p/${l.path.split('/').map(encodeURIComponent).join('/')}${q}`;
  return `#/b/${v}`;
}

export interface BookLike {
  id: string;
  vault_id: string;
}

/** The book a link points at: by vault id, then by book id, then by
 *  slug (from the vault info the app has cached). */
export function resolveBook<B extends BookLike>(l: DeepLink, books: readonly B[], slugOf: (b: B) => string | null | undefined = () => null): B | null {
  return (
    books.find((b) => b.vault_id === l.vault) ??
    books.find((b) => b.id === l.vault) ??
    books.find((b) => slugOf(b) === l.vault) ??
    null
  );
}
