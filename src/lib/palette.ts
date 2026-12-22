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

/** Keeps a key pressed while the palette's (or the menu's) chunk still loads;
 *  true when it is the layer's, false for the browser's shortcuts and for
 *  modifiers alone. What cannot be replayed is kept as "Unidentified". */
export function keepKey(keys: string[], e: KeyboardEvent): boolean {
  const { key } = e;
  // An accent, an IME, AltGr (with ⌘ it is a shortcut of the browser); ⌃n / ⌃p / ⌃j / ⌃k / ⌃d / ⌃u move in the list.
  if (e.isComposing || /^(Dead|Process|Unidentified)$/.test(key) || (e.altKey && !e.metaKey && key.length === 1) || (e.ctrlKey && /^[npjkdu]$/i.test(key))) return !!keys.push('Unidentified');
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
  if (key.length > 1 && !/^(Enter|Tab|Backspace|Delete|Insert|Home|End|Page(Up|Down)|Arrow(Up|Down|Left|Right))$/.test(key)) return false;
  // Held down: Enter must not run something by itself, nor the key that
  // opened the layer be its first text.
  if (e.repeat && (key === 'Enter' || !keys.length)) return true;
  return !!keys.push(key === 'Tab' && e.shiftKey ? 'Shift+Tab' : key);
}

/** The kept key as an event again. */
export function keyAgain(key: string): KeyboardEvent {
  const shiftKey = key === 'Shift+Tab';
  return new KeyboardEvent('keydown', { key: shiftKey ? 'Tab' : key, shiftKey, bubbles: true, cancelable: true });
}

/** What the palette makes of the kept keys: the characters, and the keys to
 *  press on the list they give (a change of the text brings the cursor back
 *  to the first row). `edited`: a first letter is a search now, not a leader
 *  key. `lost`: something could not be kept, so nothing may run by itself.
 *  `start`: the letters it opens with (the editor's `Space n`), typed first. */
export function typedAhead(keys: readonly string[], start = ''): { chars: string[]; press: string[]; edited: boolean; lost: boolean } {
  const chars = [...start];
  let press: string[] = [];
  let edited = false;
  let lost = false;
  for (const k of keys) {
    if (k === 'Enter') {
      // Alone it would run the first row, which nobody saw.
      if (lost || !(chars.length || press.length)) continue;
      press.push(k);
      break;
    }
    if (k === 'Backspace') {
      if (!chars.length) continue;
      chars.pop();
      press = [];
      edited = true;
    } else if (k.length === 1) {
      chars.push(k);
      press = [];
    } else if (/^((Shift\+)?Tab|Page(Up|Down)|Arrow(Up|Down))$/.test(k)) press.push(k);
    else if (k !== 'Delete' && k !== 'Insert') lost = true;
  }
  return { chars, press, edited, lost };
}

/** The command a fresh palette query names as a leader sequence
 *  (`Space n k` = Space opens the palette, `nk` runs "Novo quadro"). */
export function leaderCommand(commands: readonly PaletteCommand[], query: string, fresh = false): PaletteCommand | null {
  // One character only for punctuation (`Space [`): a letter is a search,
  // unless it is the first key after the Space leader (`fresh`: `Space u`, `Space b`).
  if (query.length < 2 && !(fresh && query) && !(query.length === 1 && /[^\p{L}\p{N}\s]/u.test(query))) return null;
  return commands.find((c) => c.leader === query) ?? null;
}
