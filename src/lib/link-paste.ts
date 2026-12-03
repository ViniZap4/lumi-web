// Pasting a lumi link into a note (links contract §2), lazy: a link
// copied with `Space y h` / `y b` (root-anchored) becomes relative to the
// note it lands in; a deep link to a note of this book becomes a link in
// the "Formato dos links".

import { noteLink, relativizePastedLink } from './link-format.ts';
import { parseDeepLink } from './deeplink.ts';
import type { LinkHelperDeps } from './link-helper.ts';

type Deps = Pick<LinkHelperDeps, 'notes' | 'fromPath' | 'linkFormat' | 'vaultID'>;

/** A pasted deep link (`…#/b/<vault>/n/<id>` or `/p/<path>`) to a note
 *  of the open book → a link in the chosen format; else null. */
export function linkFromDeepLink(text: string, deps: Pick<LinkHelperDeps, 'notes' | 'fromPath' | 'linkFormat' | 'vaultID'>): string | null {
  const s = (text ?? '').trim();
  const at = s.indexOf('#/b/');
  if (at < 0 || /\s/.test(s) || !(s.startsWith('#/') || /^(https?|lumi):/i.test(s))) return null;
  const l = parseDeepLink(s.slice(at));
  const vid = deps.vaultID?.();
  if (!l || !vid || l.vault !== vid) return null;
  const notes = deps.notes();
  const n = l.note ? notes.find((x) => x.id === l.note) : l.path ? notes.find((x) => x.path === l.path) : null;
  if (!n) return null;
  return noteLink(deps.linkFormat?.() ?? 'markdown', notes, deps.fromPath(), { path: n.path || n.id + '.md', title: n.title });
}

/** The rewritten paste, or null (paste the text as it was). */
export function lumiPaste(text: string, deps: Deps): string | null {
  return relativizePastedLink(text, deps.fromPath(), deps.notes()) ?? linkFromDeepLink(text, deps);
}
