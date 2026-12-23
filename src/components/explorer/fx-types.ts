// Types shared by the floating explorer (FloatingExplorer.svelte) and
// the view that runs its file operations.

import type { Entry, FolderEntry, NoteEntry } from '../../lib/notetree.ts';
import type { CreatePlan, RenamePlan, FolderRenamePlan } from '../../lib/fileops-plan.ts';
import type { MillerNav } from '../../lib/miller.svelte.ts';

/** `board`: the create makes a Kanban board (palette "Novo quadro", `Space n k`). */
export type FxPrompt = { kind: 'create'; text: string; board?: boolean } | { kind: 'rename'; text: string; entry: Entry };
export type FxPlan = CreatePlan | RenamePlan | FolderRenamePlan;
/** What the overlay does right after it opens (reader `a`, `r`, the
 *  context menu's Delete, the palette's "Filter…"). */
export type FxInitial = 'create' | 'createCanvas' | 'createBoard' | 'newFolder' | 'rename' | 'delete' | 'filter' | 'paste' | 'folderStyle' | null;

/** File operations, run by the view. */
export interface FxOps {
  offline(): boolean;
  run(p: FxPrompt, plan: FxPlan, nav: MillerNav): Promise<void>;
  remove(entry: Entry): Promise<void>;
  paste(src: Entry, nav: MillerNav): Promise<void>;
  /** Drag a note onto a folder: move it there. Returns a status line. */
  move?(noteKey: string, folder: FolderEntry): Promise<string | null>;
  /** Copy a markdown link to the note. */
  copyLink?(entry: NoteEntry): void;
  refresh?(): void;
  /** A folder was deleted: its folder styles go too (SPEC-CORES-TIPOS §7.4). */
  folderGone?(path: string): void;
}
