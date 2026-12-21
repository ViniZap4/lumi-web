// lumi's own command line (the palette in command mode), opened by
// `Space ;` everywhere (SPEC-KEYMAP, owner decision 2026-12-01: `:` is
// vim only). The editor reaches it through `:lumi`, `<leader>;` and its
// Space chord; the book shell registers the opener.

/** What the editor asks the shell to open: the command line, or the
 *  palette with the leader keys typed so far (`Space n` → `n`). */
export type ShellOpen = { mode: 'command' } | { mode: 'leader'; keys: string };

let opener: ((o: ShellOpen) => void) | null = null;

/** The shell that owns the palette registers here; returns an unregister. */
export function setCmdlineOpener(fn: (o: ShellOpen) => void): () => void {
  opener = fn;
  return () => {
    if (opener === fn) opener = null;
  };
}

/** Open lumi's command line; false when no shell is mounted. */
export function openCmdline(): boolean {
  if (!opener) return false;
  opener({ mode: 'command' });
  return true;
}

/** Open the palette with leader keys already typed (the editor's
 *  `Space n …`; the palette finishes the sequence). */
export function openLeader(keys: string): boolean {
  if (!opener) return false;
  opener({ mode: 'leader', keys });
  return true;
}

/** First keys of the leader tree the editor's Space chord hands to the
 *  palette (SPEC-KEYMAP §3.1: `Space n n|c|k|t` new note / canvas /
 *  board / from a template, `Space g h` Início, `Space i t` insert a
 *  template, `Space t n|t` task → note / toggle). */
export const LEADER_FIRST_KEYS: ReadonlySet<string> = new Set(['n', 'g', 'i', 't']);

let runner: ((id: string) => boolean) | null = null;

/** The shell registers how a palette command runs by id (`:lumirun`). */
export function setCommandRunner(fn: (id: string) => boolean): () => void {
  runner = fn;
  return () => {
    if (runner === fn) runner = null;
  };
}

/** Runs the shell's palette command `id` (vim leader maps); false when
 *  no shell is mounted or the command is not available here. */
export function runShellCommand(id: string): boolean {
  return runner ? runner(id) : false;
}

/**
 * The editor's `Space ;` chord while the vim leader is not Space (the
 * Q7 transition). Space in vim NORMAL is armed instead of moving; the
 * next key decides: `;` opens the command line, anything else replays
 * the Space to vim first (so Space keeps moving right), and so does the
 * chord timeout. A leader-tree first key (`n`) opens the palette with it
 * typed, so `Space n k` creates a board from the editor too. `u` is the
 * account switcher (SPEC-KEYMAP §4.15), `b` the open book's settings
 * (§4.16). In VISUAL only `u`, `b` and `;` are lumi's; every other key
 * replays the Space.
 */
export function spaceChordStep(armed: boolean, key: string | null, visual = false): 'arm' | 'cmdline' | 'accounts' | 'book' | 'leader' | 'replay' | 'pass' {
  if (armed) return key === ';' ? 'cmdline' : key === 'u' ? 'accounts' : key === 'b' ? 'book' : key != null && !visual && LEADER_FIRST_KEYS.has(key) ? 'leader' : 'replay';
  return key === '<Space>' ? 'arm' : 'pass';
}
