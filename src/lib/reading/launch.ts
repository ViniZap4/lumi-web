// Opens assisted reading for the note in view (lazy: the shell's `Space v r`,
// `:ler` and palette entries import this on demand). Builds the host the
// engine needs from the workspace, so neither the engine nor the entry chunk
// imports the workspace.

import { notes } from '../notes.svelte.ts';
import { vaults } from '../vaults.svelte.ts';
import { offline } from '../offline.svelte.ts';
import { uiState } from '../uistate.svelte.ts';
import { locale } from '../i18n/core.svelte.ts';
import t from '../i18n/catalog/reading.ts';
import type { Workspace } from '../../views/vault/workspace.svelte.ts';
import { enterReading, localKey } from './entry.svelte.ts';

/** The reader (or, while editing in Source, the split preview) shows the
 *  note: that is what is read. */
export function launch(ws: Workspace, hints: () => void): void {
  if (ws.pane !== 'note' || !notes.selectedID) return ws.flash(t.toast.noText, 'warn');
  const scroller = ws.edit.mode ? (ws.edit.splitRef?.previewElement() ?? null) : ws.readerEl();
  if (!scroller) return ws.flash(t.toast.needsReader, 'warn');
  const vid = vaults.selectedID;
  const nid = notes.selectedID;
  void enterReading({
    key: vid ? (offline.keyFor(vid, nid) ?? localKey(vid, nid)) : null,
    body: () => scroller.querySelector<HTMLElement>('.md-body'),
    scroller: () => scroller,
    lang: () => String(notes.content?.frontmatter?.lang ?? locale()),
    follow: (l) => {
      const wiki = l.wiki !== undefined || l.heading !== undefined;
      ws.followLink(wiki ? (l.wiki ?? '') + (l.heading ? '#' + l.heading : '') : (l.href ?? ''), 'current', ws.leafPath(), wiki);
    },
    flash: (text, tone) => ws.flash(text, tone),
    help: () => (uiState.helpOpen = true),
    hints,
  });
}
