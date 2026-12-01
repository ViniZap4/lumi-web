// lumi's own command line (the palette in command mode), opened by
// `Space ;` everywhere (SPEC-KEYMAP, owner decision 2026-12-01: `:` is
// vim only). The editor reaches it through `:lumi`, `<leader>;` and its
// Space chord; the book shell registers the opener.

let opener: (() => void) | null = null;

/** The shell that owns the palette registers here; returns an unregister. */
export function setCmdlineOpener(fn: () => void): () => void {
  opener = fn;
  return () => {
    if (opener === fn) opener = null;
  };
}

/** Open lumi's command line; false when no shell is mounted. */
export function openCmdline(): boolean {
  if (!opener) return false;
  opener();
  return true;
}

/**
 * The editor's `Space ;` chord while the vim leader is not Space (the
 * Q7 transition). Space in vim NORMAL is armed instead of moving; the
 * next key decides: `;` opens the command line, anything else replays
 * the Space to vim first (so Space keeps moving right), and so does the
 * chord timeout.
 */
export function spaceChordStep(armed: boolean, key: string | null): 'arm' | 'cmdline' | 'replay' | 'pass' {
  if (armed) return key === ';' ? 'cmdline' : 'replay';
  return key === '<Space>' ? 'arm' : 'pass';
}
