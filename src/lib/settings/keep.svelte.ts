import { tick } from 'svelte';
import type { Workspace } from '../../views/vault/workspace.svelte.ts';
import { rememberScroll } from '../book-home.ts';
import { notes } from '../notes.svelte.ts';
import { vaults } from '../vaults.svelte.ts';
import type { bookShell } from './shell.ts';

/** The open book as it is on screen, for the way back from another
 *  book's settings (lib/settings/visit): its note, panes, mode, scroll
 *  and, in the editor, the cursor. */
export function keepBook(ws: Workspace): typeof bookShell.kept {
  const vault = vaults.selectedID;
  if (!vault || ws.plannedFor !== vault) return null;
  const { pane, soloApp, soloTab } = ws;
  const note = notes.selectedID;
  const panes = $state.snapshot(ws.panes.state) as Workspace['panes']['state'];
  const primary = ws.panes.primaryLeaf;
  const cm = ws.edit.mode ? (ws.edit.editorRef?.editorView() ?? null) : null;
  const cursor = cm?.state.selection.main.head ?? 0;
  const editing = ws.edit.mode;
  const top = editing ? (cm?.scrollDOM.scrollTop ?? 0) : (ws.readerEl()?.scrollTop ?? 0);
  const restore = (): void => {
    const there = !!note && notes.list.some((n) => n.id === note);
    if (!there && !soloApp) {
      ws.pane = 'home';
      return;
    }
    if (panes) {
      ws.panes.primaryLeaf = primary;
      ws.panes.state = panes;
    }
    ws.soloApp = soloApp;
    ws.soloTab = soloTab;
    ws.pane = pane;
    if (!there) return;
    ws.noteHistory.visit(note);
    void notes.select(note).then(async () => {
      if (notes.selectedID !== note || vaults.selectedID !== vault) return;
      if (!editing) {
        if (top > 0) rememberScroll(vault, note, top);
        ws.restoreScroll(vault, note);
        await tick();
        if (panes) ws.panes.focusLeaf(ws.panes.activeLeafId);
        else ws.focusReader();
        return;
      }
      await ws.edit.enter();
      for (let i = 0; i < 120 && ws.edit.mode && notes.selectedID === note; i++) {
        const v = ws.edit.editorRef?.editorView();
        if (v && v.state.doc.length > 0) {
          v.dispatch({ selection: { anchor: Math.min(cursor, v.state.doc.length) } });
          v.scrollDOM.scrollTop = top;
          v.focus();
          return;
        }
        await new Promise((r) => setTimeout(r, 25));
      }
    });
  };
  return { vault, restore };
}
