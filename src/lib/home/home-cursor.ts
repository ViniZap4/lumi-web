// Início's cursor (keyboard pass, owner 2026-12-03): one cursor over the
// flat list Hoje → Recentes → Livros → Ações (the Apple client's
// InicioNav order), kept on its item while the sections fill in, and
// remembered for the session so `Space g h` comes back to the same row.
// Pure, plus a module-level memory (never persisted: rows are per
// device and the memory is per tab).

export type HomeSection = 'hoje' | 'recentes' | 'livros' | 'acoes';

export const HOME_SECTIONS: readonly HomeSection[] = ['hoje', 'recentes', 'livros', 'acoes'];

/** Where the cursor is: the item's key, the row it was on (a vanished
 *  item leaves the cursor on the same row), and whether the user moved
 *  it. Until then it sits on the first row, wherever Hoje's late rows
 *  push things. */
export interface HomeCursor {
  key: string | null;
  hint: number;
  touched: boolean;
}

export const HOME_CURSOR_START: HomeCursor = { key: null, hint: 0, touched: false };

/** The cursor's index in `keys` (0 when the list is empty). */
export function cursorIndex(keys: readonly string[], c: HomeCursor): number {
  if (keys.length === 0) return 0;
  if (!c.touched) return 0;
  const i = c.key != null ? keys.indexOf(c.key) : -1;
  return i >= 0 ? i : Math.max(0, Math.min(keys.length - 1, c.hint));
}

/** The cursor standing on row `i`. */
export function cursorAt(keys: readonly string[], i: number): HomeCursor {
  const at = Math.max(0, Math.min(keys.length - 1, i));
  return { key: keys[at] ?? null, hint: at, touched: true };
}

/** Tab / Shift-Tab: the first row of the next (previous) section that has
 *  rows, wrapping. `secs[i]` is row i's section. */
export function sectionJump(secs: readonly HomeSection[], cur: number, dir: 1 | -1): number | null {
  if (secs.length === 0) return null;
  let s = HOME_SECTIONS.indexOf(secs[cur] ?? 'hoje');
  for (let n = 0; n < HOME_SECTIONS.length; n++) {
    s = (s + dir + HOME_SECTIONS.length) % HOME_SECTIONS.length;
    const at = secs.indexOf(HOME_SECTIONS[s]);
    if (at >= 0) return at;
  }
  return null;
}

let memory: HomeCursor = HOME_CURSOR_START;

/** The cursor Início left with (this tab, this session). */
export function rememberedCursor(): HomeCursor {
  return memory;
}

export function rememberCursor(c: HomeCursor): void {
  memory = c;
}

/** Sign-out / tests: forget it. */
export function forgetCursor(): void {
  memory = HOME_CURSOR_START;
}
