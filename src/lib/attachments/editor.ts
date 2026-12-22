// Paste / drop a file into the editor (Live and Source): upload it to
// `attachments/<name>` and insert `![name](<path to it>)` where it was
// dropped (ATTACHMENTS.md "Upload UX"). While the upload runs an inline
// "enviando…" chip sits at that spot: a decoration in a StateField whose
// position maps through every edit (local or remote), never text in the
// document. Success is ONE ranged insert, its own undo step; failure is
// a toast with the reason and the chip goes away. Only the handlers
// live in the editor chunk; the rest loads on the first file.

import type { Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

export interface UploadDeps {
  vaultID(): string | null;
  /** The note written in, as it is named when the upload lands ('': not
   *  known). */
  notePath(): string;
  /** Upload one file; resolves to the stored book path. */
  upload?(vaultID: string, file: File, name: string): Promise<string>;
  /** User-facing failure (toast). */
  notify?(text: string): void;
  now?(): Date;
}

function filesOf(dt: DataTransfer | null): File[] {
  if (!dt) return [];
  const out: File[] = [];
  for (const f of Array.from(dt.files ?? [])) out.push(f);
  if (!out.length) {
    for (const it of Array.from(dt.items ?? [])) {
      if (it.kind === 'file') {
        const f = it.getAsFile();
        if (f) out.push(f);
      }
    }
  }
  return out;
}

/** The upload itself is a lazy chunk (upload-run.ts). */
function startUpload(view: EditorView, pos: number, files: File[], deps: UploadDeps): void {
  void import('./upload-run.ts').then((m) => m.uploadAt(view, pos, files, deps)).catch(() => deps.notify?.('falha no envio'));
}

/** The editor extension: paste / drop handlers (the placeholder field
 *  joins the state on the first upload, upload-run.ts). */
export function attachmentUploads(deps: UploadDeps): Extension {
  return [
    EditorView.domEventHandlers({
      paste(e, view) {
        const files = filesOf(e.clipboardData);
        if (!files.length || view.state.readOnly || !deps.vaultID()) return false;
        e.preventDefault();
        startUpload(view, view.state.selection.main.head, files, deps);
        return true;
      },
      drop(e, view) {
        const files = filesOf(e.dataTransfer);
        if (!files.length || view.state.readOnly || !deps.vaultID()) return false;
        e.preventDefault();
        const pos = view.posAtCoords({ x: e.clientX, y: e.clientY }) ?? view.state.selection.main.head;
        startUpload(view, pos, files, deps);
        return true;
      },
    }),
  ];
}
