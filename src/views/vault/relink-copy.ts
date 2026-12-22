// A pasted note keeps its links (LUMI-337). Its own lazy chunk: a paste needs
// none of the move and convert dialogs of links-ui.ts.

import { notes } from '../../lib/notes.svelte.ts';
import { notePath } from '../../lib/links-convert.ts';

/** The text of the note at `from` for a copy of it in `dir`: its relative
 *  links and images keep pointing at the same files. `unread`: the book's
 *  files could not be listed and some of them are named here. */
export async function relinkCopy(vid: string, body: string, from: string, dir: string): Promise<{ body: string; unread: boolean }> {
  const [{ LinkIndex, isInternalDest, relinkBody, scanLinks }, { fileStore }, { hrefPath }, { pathKind }] = await Promise.all([import('../../lib/ops/links.ts'), import('../../lib/attachments/store.ts'), import('../../lib/link-resolve.ts'), import('../../lib/suggest/scan.ts')]);
  const files = await fileStore().files(vid).catch(() => null);
  const isFile = (dest: string) => isInternalDest(dest) && !!pathKind(hrefPath(dest)) && !hrefPath(dest).startsWith('/');
  return {
    body: relinkBody(new LinkIndex([...notes.list.map(notePath), ...(files ?? []).map((f) => f.path)]), body, from, dir ? `${dir}/n.md` : 'n.md'),
    unread: !files && scanLinks(body, 0).some((l) => !l.wiki && isFile(l.dest)),
  };
}
