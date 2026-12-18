// The web client's frontmatter split (SPEC-LFM §2.2). Renderers receive the
// note body; the vectors give the whole file, so callers split first.
// Pure and DOM-free.
//
// Known divergence from the server split, pinned as XFAIL in the web LFM
// suite: `...` is accepted as the closing fence here, and an empty block
// (`---\n---`) is not recognised.

/** Strip a leading YAML frontmatter block. */
export function stripFrontmatter(src: string): string {
  const m = /^---\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)\s*(?:\r?\n|$)/.exec(src);
  return m ? src.slice(m[0].length) : src;
}

/** The body plus the raw YAML between the fences (`null` without a
 *  frontmatter block): the render tree's `doc.frontmatter`. */
export function splitFrontmatter(src: string): { frontmatter: string | null; body: string } {
  const body = stripFrontmatter(src);
  if (body.length === src.length) return { frontmatter: null, body: src };
  const head = src.slice(0, src.length - body.length).replace(/\r\n?/g, '\n');
  const lines = head.split('\n');
  // lines[0] is the opening fence; the closing fence is the last
  // non-empty line of `head`.
  let end = lines.length - 1;
  while (end > 0 && lines[end] === '') end--;
  return { frontmatter: lines.slice(1, end).join('\n'), body };
}
