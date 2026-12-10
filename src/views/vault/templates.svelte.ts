// Templates in the book shell (SPEC-TEMPLATES §6.2):
//   "Nova nota a partir de modelo…" (`Space n t`) — picker + name, then
//      note.create {path, template} on the executor (the folder's rule
//      still names the file);
//   "Inserir modelo…" (`Space i t`) — template.insert at the caret,
//      planned on the live text, one `lumi:op` transaction (one undo),
//      the result's cursor placed;
//   "Transformar tarefa em nota" (`Space t n`) — task.promote for the
//      task under the caret;
//   `Space t t` — task.toggle for the task under the caret (live).
// The picker (TemplateDialog.svelte) is lazy; so is lib/templates.

import { vaults } from '../../lib/vaults.svelte.ts';
import type { Workspace } from './workspace.svelte.ts';
import type { TemplateEntry } from '../../lib/templates/templates.ts';
import tt from '../../lib/i18n/catalog/templatesShell.ts';

export type TemplateDialogState =
  | { mode: 'new'; folder: string; vaultID: string }
  | { mode: 'insert'; vaultID: string }
  | { mode: 'choose'; vaultID: string; title: string; resolve: (t: TemplateEntry | null | undefined) => void };

const actions = () => import('./templates-actions.ts');

export class TemplatesController {
  dialog = $state<TemplateDialogState | null>(null);

  constructor(private readonly ws: Workspace) {}

  /** Registers the chooser views outside the shell context use. */
  install(): void {
    $effect(() => {
      let off: (() => void) | null = null;
      let gone = false;
      void import('../../lib/templates/chooser.ts').then((c) => {
        if (!gone) off = c.setTemplateChooser((title) => this.choose(title));
      });
      return () => {
        gone = true;
        off?.();
      };
    });
  }

  private book(): string | null {
    const vid = vaults.selectedID;
    if (!vid) return null;
    if (this.ws.readOnlyBook) {
      this.ws.flash(tt.readOnlyNew, 'warn');
      return null;
    }
    return vid;
  }

  /** The folder a new note goes to: the open note's, else the root. */
  private currentFolder(): string {
    return this.ws.pane === 'note' ? this.ws.noteFolder : '';
  }

  /** `Space n t`. */
  beginNew = (folder?: string): void => {
    const vid = this.book();
    if (!vid) return;
    this.dialog = { mode: 'new', folder: folder ?? this.currentFolder(), vaultID: vid };
  };

  /** `Space i t` (needs the editor). */
  beginInsert = (): void => {
    const vid = this.book();
    if (!vid) return;
    const s = this.ws.edit.session;
    if (!this.ws.edit.mode || !s?.editable) {
      this.ws.flash(tt.openToInsert, 'warn');
      return;
    }
    this.dialog = { mode: 'insert', vaultID: vid };
  };

  /** A template choice for card / task promotion: null = none (the
   *  folder rule decides), undefined = cancelled. */
  choose(title: string): Promise<TemplateEntry | null | undefined> {
    const vid = vaults.selectedID;
    if (!vid) return Promise.resolve(undefined);
    return new Promise((resolve) => {
      this.dialog = { mode: 'choose', vaultID: vid, title, resolve };
    });
  }

  close = (): void => {
    const d = this.dialog;
    this.dialog = null;
    if (d?.mode === 'choose') d.resolve(undefined);
  };

  /** The dialog's pick. */
  pick = async (t: TemplateEntry | null, name: string, folder: string): Promise<string | null> => {
    const d = this.dialog;
    if (!d) return null;
    if (d.mode === 'choose') {
      this.dialog = null;
      d.resolve(t);
      return null;
    }
    const A = await actions();
    if (d.mode === 'insert') {
      if (!t) return null;
      const err = await A.insert(this.ws, d.vaultID, t);
      if (!err) this.dialog = null;
      return err;
    }
    const n = name.trim();
    if (!n) return tt.nameRequired;
    const err = await A.create(this.ws, d.vaultID, folder, n, t);
    if (!err) this.dialog = null;
    return err;
  };

  /** `Space t n`: the task under the caret becomes a note. */
  promoteAtCursor = async (): Promise<void> => {
    const vid = this.book();
    if (vid) await (await actions()).promoteAtCursor(this.ws, vid);
  };

  /** `Space t c`: cancel / reopen the task under the caret. */
  cancelAtCursor = async (): Promise<void> => {
    await (await actions()).cancelAtCursor(this.ws);
  };

  /** `Space t r`: the recurrence editor on the task under the caret. */
  recurrenceAtCursor = async (): Promise<void> => {
    await (await actions()).recurrenceAtCursor(this.ws);
  };

  /** `Space t t`: toggle the task under the caret (one undo). */
  toggleAtCursor = async (): Promise<void> => {
    await (await actions()).toggleAtCursor(this.ws);
  };
}
