// Drag and drop of internal note links (SPEC-NAVEGACAO §5.6).
// A drag of a lumi note link (reader, Live editor, explorer row, board
// card, panel link) carries:
//   - `application/x-lumi-link`: `{vault, path}` JSON (+ the web's `note`
//     id when known), read by a
//     pane drop (edge = split on that side, centre = open there);
//   - `text/uri-list` + `text/plain`: the deep link `#/b/<vault>/n/<note>`,
//     so a drop outside the window does the browser default (a new tab).
// External links never get the custom type. Pure except the one
// module-level record of the drag this window started (a drop on the
// pane it came from is not a navigation).

import { formatDeepLink } from './deeplink.ts';
import { NOTE_DRAG_TYPE } from './pane-drop.ts';

export const LINK_MIME = 'application/x-lumi-link';

export interface LinkDrag {
  /** The vault id of the book. */
  vault: string;
  /** Book-relative path of the note. */
  path: string;
  /** The note id (web extra; the deep link uses it). */
  note?: string;
}

const MAX = 1024;
const ok = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= MAX && !/[\u0000-\u001f\u007f]/.test(v);

/** The absolute deep link of a payload (`origin + pathname + #/b/…/n/…`). */
export function linkDragURL(p: LinkDrag, base: { origin: string; pathname: string } = location): string {
  return base.origin + base.pathname + formatDeepLink(p.note ? { vault: p.vault, note: p.note } : { vault: p.vault, path: p.path });
}

let live: { p: LinkDrag; leaf: string | null } | null = null;

/** Write a link drag on `dt` (dragstart). `leaf`: the pane it starts in. */
export function writeLinkDrag(dt: DataTransfer, p: LinkDrag, leaf: string | null = null, base?: { origin: string; pathname: string }): void {
  const url = linkDragURL(p, base);
  dt.setData(LINK_MIME, JSON.stringify({ vault: p.vault, path: p.path, ...(p.note ? { note: p.note } : {}) }));
  dt.setData('text/uri-list', url);
  dt.setData('text/plain', url);
  live = { p, leaf };
}

/** The drag this window started, while it lasts. */
export function liveLinkDrag(): { p: LinkDrag; leaf: string | null } | null {
  return live;
}

export function endLinkDrag(): void {
  live = null;
}

/** A lumi link or explorer row is being dragged (dragover: types only). */
export function isLumiDrag(types: ArrayLike<string> | null | undefined): boolean {
  if (!types) return false;
  const ts = Array.from(types);
  return ts.includes(LINK_MIME) || ts.includes(NOTE_DRAG_TYPE);
}

/** The payload of a drop; null when absent or malformed (never trusted). */
export function readLinkDrag(dt: Pick<DataTransfer, 'getData'> | null | undefined): LinkDrag | null {
  const raw = dt?.getData(LINK_MIME);
  if (!raw || raw.length > 4 * MAX) return null;
  try {
    const v = JSON.parse(raw) as Record<string, unknown>;
    if (!v || !ok(v.vault) || !ok(v.path)) return null;
    return { vault: v.vault, path: v.path, ...(ok(v.note) ? { note: v.note } : {}) };
  } catch {
    return null;
  }
}
