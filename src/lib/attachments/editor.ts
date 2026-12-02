// Paste / drop a file into the editor (Live and Source): upload it to
// `attachments/<name>` and insert `![[attachments/<name>]]` where it was
// dropped (ATTACHMENTS.md "Upload UX"). While the upload runs an inline
// "enviando…" chip sits at that spot: a decoration in a StateField whose
// position maps through every edit (local or remote), never text in the
// document. Success is ONE ranged insert, its own undo step; failure is
// a toast with the reason and the chip goes away.

import { StateEffect, StateField, type Extension } from '@codemirror/state';
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view';
import { undoUnit } from '../undo-unit.ts';

export interface UploadDeps {
  vaultID(): string | null;
  /** Upload one file; resolves to the stored book path. */
  upload?(vaultID: string, file: File, name: string): Promise<string>;
  /** User-facing failure (toast). */
  notify?(text: string): void;
  now?(): Date;
}

const addPending = StateEffect.define<{ id: number; pos: number; label: string }>({
  map: (v, ch) => ({ ...v, pos: ch.mapPos(v.pos, 1) }),
});
const removePending = StateEffect.define<number>();

class PendingWidget extends WidgetType {
  constructor(readonly id: number, readonly label: string) {
    super();
  }
  eq(o: PendingWidget) {
    return o.id === this.id;
  }
  toDOM(): HTMLElement {
    const s = document.createElement('span');
    s.className = 'cm-upload-pending';
    s.setAttribute('aria-live', 'polite');
    s.textContent = `enviando ${this.label}…`;
    return s;
  }
  ignoreEvent() {
    return true;
  }
}

export const pendingUploads = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(set, tr) {
    set = set.map(tr.changes);
    for (const e of tr.effects) {
      if (e.is(addPending)) {
        set = set.update({ add: [Decoration.widget({ widget: new PendingWidget(e.value.id, e.value.label), side: 1 }).range(e.value.pos)] });
      } else if (e.is(removePending)) {
        set = set.update({ filter: (_f, _t, d) => (d.spec.widget as PendingWidget).id !== e.value });
      }
    }
    return set;
  },
  provide: (f) => EditorView.decorations.from(f),
});

/** Where the placeholder `id` sits now (null: gone). */
export function pendingPos(view: EditorView, id: number): number | null {
  let at: number | null = null;
  view.state.field(pendingUploads, false)?.between(0, view.state.doc.length, (from, _to, d) => {
    if ((d.spec.widget as PendingWidget).id === id) {
      at = from;
      return false;
    }
    return undefined;
  });
  return at;
}

let seq = 0;

/** Start uploads for `files` at `pos`; returns when all settle. */
export async function uploadAt(view: EditorView, pos: number, files: readonly File[], deps: UploadDeps): Promise<void> {
  const vaultID = deps.vaultID();
  if (!vaultID || view.state.readOnly) return;
  const store = await import('./store.ts');
  const now = deps.now?.() ?? new Date();
  const jobs = files.map((file) => {
    // A pasted clipboard image has a generic name ("image.png"): stamp it.
    const pasted = !file.name || /^image\.(png|jpe?g|gif|webp)$/i.test(file.name);
    const name = store.safeFileName(pasted && file.type.startsWith('image/') ? store.pastedName(file.type, now) : store.nameFor(file));
    const id = ++seq;
    return { file, name, id };
  });
  const bad = jobs.filter((j) => !store.ALLOWED_EXT.has(store.extOf(j.name)));
  for (const j of bad) deps.notify?.(`${j.name}: ${store.fileErrorText(415)}`);
  const ok = jobs.filter((j) => !bad.includes(j));
  if (!ok.length) return;
  view.dispatch({ effects: ok.map((j) => addPending.of({ id: j.id, pos, label: j.name })) });
  const up = deps.upload ?? ((v: string, f: File, n: string) => store.fileStore().upload(v, n, f));
  await Promise.all(
    ok.map(async (j) => {
      try {
        const path = await up(vaultID, j.file, j.name);
        const at = pendingPos(view, j.id);
        if (at == null) return;
        const before = at > 0 ? view.state.sliceDoc(at - 1, at) : '\n';
        // Several files at one spot: keep them apart.
        const insert = (before && !/\s/.test(before) && before !== '(' ? ' ' : '') + store.embedFor(path);
        view.dispatch({
          changes: { from: at, insert },
          effects: removePending.of(j.id),
          annotations: undoUnit.of({}),
          userEvent: 'input.paste',
        });
      } catch (e) {
        if (view.state.field(pendingUploads, false)) view.dispatch({ effects: removePending.of(j.id) });
        deps.notify?.(`${j.name}: ${e instanceof Error ? e.message : 'falha no envio'}`);
      }
    }),
  );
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

/** The editor extension: paste / drop handlers + the placeholder field. */
export function attachmentUploads(deps: UploadDeps): Extension {
  return [
    pendingUploads,
    EditorView.domEventHandlers({
      paste(e, view) {
        const files = filesOf(e.clipboardData);
        if (!files.length || view.state.readOnly || !deps.vaultID()) return false;
        e.preventDefault();
        void uploadAt(view, view.state.selection.main.head, files, deps);
        return true;
      },
      drop(e, view) {
        const files = filesOf(e.dataTransfer);
        if (!files.length || view.state.readOnly || !deps.vaultID()) return false;
        e.preventDefault();
        const pos = view.posAtCoords({ x: e.clientX, y: e.clientY }) ?? view.state.selection.main.head;
        void uploadAt(view, pos, files, deps);
        return true;
      },
    }),
  ];
}
