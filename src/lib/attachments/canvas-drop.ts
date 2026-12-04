// Files dropped on a canvas (lazy chunk): upload each to attachments/
// and hand back the stored path for a `file` node (ATTACHMENTS.md).

import { fmt } from '../i18n/core.svelte.ts';
import te from '../i18n/catalog/editor.ts';
import { ALLOWED_EXT, extOf, fileErrorText, fileStore, nameFor, safeFileName } from './store.ts';

export interface CanvasDropDeps {
  /** Add one file node for `path`, `i`-th of the drop (one commit each). */
  add(path: string, i: number): void;
  flash(text: string): void;
}

export async function dropOnCanvas(vaultID: string, files: readonly File[], deps: CanvasDropDeps): Promise<void> {
  await Promise.all(
    files.map(async (f, i) => {
      const name = safeFileName(nameFor(f));
      if (!ALLOWED_EXT.has(extOf(name))) return deps.flash(`${name}: ${fileErrorText(415)}`);
      deps.flash(fmt(te.files.uploading, { name }));
      try {
        deps.add(await fileStore().upload(vaultID, name, f), i);
      } catch (err) {
        deps.flash(`${name}: ${err instanceof Error ? err.message : te.files.uploadFailed}`);
      }
    }),
  );
}
