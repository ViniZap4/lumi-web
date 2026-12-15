// Which keymap vector rows belong to the navigation wave (SPEC-KEYMAP
// §4.10). Other per-context harnesses (Início, settings) leave them to
// nav-keys.vectors.test.ts while those screens have not wired them. The
// quiet note's keys (SPEC-KEYMAP §4.12, `change: NOTA`) are this resolver's.
export function isNavVectorRow(c: { id?: string; context: string; expect: { command: string | null }; change?: string; changes_for?: string[] }): boolean {
  const cmd = c.expect.command ?? '';
  if (/^(nav\.|window\.|panel\.|project\.display$)/.test(cmd) || c.context === 'panel' || c.change === 'NOTA') return true;
  // The panel editor's spatial `Ctrl-w` (SPEC-NAVEGACAO-PROJETOS §3.2).
  if (c.context === 'editor.normal' && /\.inPanel\./.test(c.id ?? '')) return true;
  // The quiet note (SPEC-KEYMAP §4.12; marked NOTA until the clients gated it).
  if (isQuietNoteRow(c)) return true;
  return cmd === 'hints.start' && c.context !== 'reading' && (c.change === 'parity' || (c.changes_for ?? []).includes('web'));
}

/** The quiet note's rows: the `comments` context, `Space v c` / `Space v p`
 *  and `C` in the note contexts (SPEC-KEYMAP §4.12). */
export function isQuietNoteRow(c: { id?: string; context: string; expect: { command: string | null }; change?: string }): boolean {
  const cmd = c.expect.command ?? '';
  if (c.change === 'NOTA' || c.context === 'comments') return true;
  const note = ['reader', 'preview', 'editor.normal'].includes(c.context);
  return note && (/^comment\./.test(cmd) || cmd === 'issue.props.toggle' || /\.nota$/.test(c.id ?? ''));
}
