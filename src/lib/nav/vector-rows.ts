// Which keymap vector rows belong to the navigation wave (SPEC-KEYMAP
// §4.10). Other per-context harnesses (Início, settings) leave them to
// nav-keys.vectors.test.ts while those screens have not wired them.
export function isNavVectorRow(c: { context: string; expect: { command: string | null }; change?: string; changes_for?: string[] }): boolean {
  const cmd = c.expect.command ?? '';
  if (/^(nav\.|window\.|panel\.|project\.display$)/.test(cmd) || c.context === 'panel') return true;
  return cmd === 'hints.start' && c.context !== 'reading' && (c.change === 'parity' || (c.changes_for ?? []).includes('web'));
}
