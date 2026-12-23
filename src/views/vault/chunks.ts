// The book shell's lazy chunks. They are kept out of the boot chunk
// (markdown rendering, mini canvases / boards, the hover card) and
// preloaded once the browser is idle after the first paint, so opening
// a note or the explorer's preview rarely waits on the network.

import { lazyComponent } from './lazy.svelte.ts';

/** The palette with the book's commands, and the context menu. */
export const ShellPalette = lazyComponent(() => import('./ShellPalette.svelte'));
export const ShellMenu = lazyComponent(() => import('./ShellMenu.svelte'));
/** The commands alone: the editor's leader maps run them by id. */
export const loadPaletteCommands = () => import('./palette-commands.ts');

export const loadPrimaryNote = () => import('./PrimaryNote.svelte');
export const loadNotePane = () => import('../../components/NotePane.svelte');
export const loadHoverCard = () => import('../../components/HoverCard.svelte');
export const loadFxNotePreview = () => import('../../components/explorer/FxNotePreview.svelte');

/** The outline beside the reader: only there on wide screens, only with a note open. */
export const TocRail = lazyComponent(() => import('../../components/TocRail.svelte'));

export function preloadBookChunks(): void {
  // Offline or a deploy in between: they load on first use.
  for (const p of [ShellPalette.preload(), ShellMenu.preload(), loadPrimaryNote(), TocRail.preload(), loadFxNotePreview(), loadHoverCard()]) p.catch(() => {});
}
