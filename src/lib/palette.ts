// Command palette entries (components/CommandPalette.svelte).
export interface PaletteCommand {
  id: string;
  title: string;
  /** Key hint shown at the right (`a`, `zp`, `⌘E`). */
  keys?: string;
  /** Extra search words. */
  group?: string;
  /** Leader-tree keys after Space (`nk` = `Space n k`, SPEC-KEYMAP
   *  §3.1): typed as the whole query of a fresh palette, they run the
   *  command at once. */
  leader?: string;
  run: () => void;
}

/** The command a fresh palette query names as a leader sequence
 *  (`Space n k` = Space opens the palette, `nk` runs "Novo quadro"). */
export function leaderCommand(commands: readonly PaletteCommand[], query: string, fresh = false): PaletteCommand | null {
  // One character only for punctuation (`Space [`): a letter is a search,
  // unless it is the first key after the Space leader (`fresh`: `Space u`, `Space b`).
  if (query.length < 2 && !(fresh && query) && !(query.length === 1 && /[^\p{L}\p{N}\s]/u.test(query))) return null;
  return commands.find((c) => c.leader === query) ?? null;
}
