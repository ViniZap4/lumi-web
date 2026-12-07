// The explorer hides the book's project folders (`Issues/`, `Ciclos/`,
// `Releases/`, book root only; `projects.folders`) while the book is model 2,
// so thousands of issue files never flood navigation (SPEC-PROJECTS-V2
// §3.5). The device setting `books.explorer.show-project-folders` shows
// them. Hidden is not unreachable: links, `gf`, quick open, search and the
// project views still reach them. The book's model is read once per book
// from its settings (cached); until it arrives nothing is hidden.

import { books } from '../books.svelte.ts';
import { getBookSettings } from '../dates/settings-api.ts';

export const SHOW_PROJECT_FOLDERS = 'books.explorer.show-project-folders';
const DEFAULTS = ['Issues', 'Ciclos', 'Releases'];

/** The device value, read straight from `lumi.v2.settings` (the settings
 *  registry itself stays out of the shell chunk). */
function showFolders(): boolean {
  try {
    const j = JSON.parse(localStorage.getItem('lumi.v2.settings') ?? 'null') as { settings?: Record<string, unknown> } | null;
    return j?.settings?.[SHOW_PROJECT_FOLDERS] === true;
  } catch {
    return false;
  }
}

interface Wire {
  projects?: { model?: number; folders?: { issues?: string; cycles?: string; releases?: string } };
}

/** The folders to hide for a book's settings (none unless model 2). */
export function projectFoldersOf(w: Wire | null | undefined): string[] {
  if (w?.projects?.model !== 2) return [];
  const f = w.projects.folders;
  return [f?.issues || DEFAULTS[0], f?.cycles || DEFAULTS[1], f?.releases || DEFAULTS[2]].map((x) => x.replace(/^\/+|\/+$/g, '')).filter(Boolean);
}

class HiddenFolders {
  private byVault = $state.raw<ReadonlyMap<string, readonly string[]>>(new Map());
  private asked = new Set<string>();
  /** Bumped when the device setting changes. */
  private rev = $state(0);

  constructor() {
    if (typeof window !== 'undefined') window.addEventListener('lumi:settings', () => this.rev++);
  }

  /** Root folders to hide in `vaultID` right now (reactive). */
  folders(vaultID: string | null | undefined): readonly string[] {
    void this.rev;
    if (!vaultID) return [];
    if (showFolders()) return [];
    if (!this.asked.has(vaultID)) this.load(vaultID);
    return this.byVault.get(vaultID) ?? [];
  }

  private load(vaultID: string): void {
    this.asked.add(vaultID);
    const client = books.clientForVault(vaultID);
    if (!client) return void this.asked.delete(vaultID);
    void getBookSettings(client, vaultID).then(
      (w) => {
        const next = new Map(this.byVault);
        next.set(vaultID, projectFoldersOf(w as Wire));
        this.byVault = next;
      },
      () => this.asked.delete(vaultID),
    );
  }

  /** The book's model changed (settings edited): read it again. */
  forget(vaultID: string): void {
    this.asked.delete(vaultID);
    const next = new Map(this.byVault);
    next.delete(vaultID);
    this.byVault = next;
  }
}

export const hiddenFolders = new HiddenFolders();
