// Independent windows on the web (SPEC-NAVEGACAO §5.3): a window is a
// browser tab opened through a plain deep link with `?window=new`. A tab
// that carries the marker is *secondary*: it never reads or writes the
// book's saved layout (only the primary tab does), keeping its own in
// sessionStorage. The marker is remembered in sessionStorage so a reload
// stays secondary. Pure helpers + two storage reads; no DOM.

const KEY = 'lumi.window';
let role: 'primary' | 'secondary' | null = null;

export function windowParam(hash: string): string | null {
  const q = (hash ?? '').indexOf('?');
  if (q < 0) return null;
  const v = new URLSearchParams(hash.slice(q + 1)).get('window');
  return v && /^[a-z0-9-]{1,16}$/.test(v) ? v : null;
}

/** Decide this tab's role once, from the launch hash / session marker. */
export function initWindowRole(hash: string = typeof location === 'undefined' ? '' : location.hash): 'primary' | 'secondary' {
  if (role) return role;
  let marked = !!windowParam(hash);
  try {
    if (marked) sessionStorage.setItem(KEY, '1');
    else marked = sessionStorage.getItem(KEY) === '1';
  } catch {
    /* storage unavailable: primary */
  }
  return (role = marked ? 'secondary' : 'primary');
}

export const isSecondaryWindow = (): boolean => initWindowRole() === 'secondary';

/** The storage that holds this tab's saved pane layout. */
export function layoutStore(): Storage {
  return isSecondaryWindow() ? sessionStorage : localStorage;
}

/** A deep link to a new window: Início, a book's calm home, or a note. */
export function newWindowUrl(l: { vault?: string; note?: string; view?: string } = {}, base = typeof location === 'undefined' ? '' : location.origin + location.pathname): string {
  const v = l.vault ? encodeURIComponent(l.vault) : '';
  let hash = '#/home';
  if (v) hash = l.note ? `#/b/${v}/n/${encodeURIComponent(l.note)}` : `#/b/${v}`;
  const q = new URLSearchParams();
  if (l.note && l.view && /^[a-z0-9-]{1,32}$/.test(l.view)) q.set('view', l.view);
  q.set('window', 'new');
  return `${base}${hash}?${q.toString()}`;
}

/** Open a new window (tab). `noopener`: a fresh session storage. */
export function openWindow(url: string): boolean {
  try {
    window.open(url, '_blank', 'noopener');
    return true;
  } catch {
    return false;
  }
}

/** Test hook. */
export function resetWindowRole(): void {
  role = null;
}
