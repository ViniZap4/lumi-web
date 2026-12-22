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

/** Keeps a key pressed while the palette's chunk still loads in `keys`; false
 *  when it is not one the palette takes. After Enter there is nothing to add. */
export function typeAhead(keys: string[], key: string): boolean {
  if (key !== 'Backspace' && key.length !== 1 && !/^(Arrow(Up|Down)|Enter)$/.test(key)) return false;
  if (keys.includes('Enter')) return true;
  if (key !== 'Backspace') return !!keys.push(key);
  const last = keys.map((k) => k.length === 1).lastIndexOf(true);
  if (last >= 0) keys.splice(last, 1);
  return true;
}

/** What `typeAhead` kept: the characters, and the keys to press on the list
 *  they give (typing brings the cursor back to the first row). */
export function typedAhead(keys: readonly string[]): { chars: string[]; press: string[] } {
  const last = keys.map((k) => k.length === 1).lastIndexOf(true);
  return { chars: keys.filter((k) => k.length === 1), press: keys.slice(last + 1) };
}

/** The command a fresh palette query names as a leader sequence
 *  (`Space n k` = Space opens the palette, `nk` runs "Novo quadro"). */
export function leaderCommand(commands: readonly PaletteCommand[], query: string, fresh = false): PaletteCommand | null {
  // One character only for punctuation (`Space [`): a letter is a search,
  // unless it is the first key after the Space leader (`fresh`: `Space u`, `Space b`).
  if (query.length < 2 && !(fresh && query) && !(query.length === 1 && /[^\p{L}\p{N}\s]/u.test(query))) return null;
  return commands.find((c) => c.leader === query) ?? null;
}
