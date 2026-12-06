// LFM 1.x render-tree adapter for the web renderer (docs/SPEC-LFM.md §5).
// The mapping lives in lib/reading/tree.ts (reading mode uses it too); this
// file renders markdown with lib/markdown.ts and maps the output.
// Needs a DOM (jsdom), like markdown.test.ts.

import { renderBlocks } from '../lib/markdown.ts';
import { stripFrontmatter } from '../lib/hover-preview.ts';
import { treeOfNodes, type DocTree } from '../lib/reading/tree.ts';

export type { Inline, Block, DocTree } from '../lib/reading/tree.ts';

/** Render `src` with the web renderer and map the output to the tree. */
export function webRenderTree(src: string): DocTree {
  const { frontmatter, body } = splitFrontmatter(src);
  const host = document.createElement('div');
  host.innerHTML = renderBlocks(body).map((b) => b.html).join('');
  return { t: 'doc', frontmatter, c: treeOfNodes(Array.from(host.childNodes)) };
}

/** The web client's own frontmatter split (hover-preview.ts) plus the
 *  raw YAML between the fences, for the tree's `frontmatter` field. */
function splitFrontmatter(src: string): { frontmatter: string | null; body: string } {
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

