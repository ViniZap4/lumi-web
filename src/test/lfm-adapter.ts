// LFM 1.x render-tree adapter for the web renderer (docs/SPEC-LFM.md §5).
// The mapping lives in lib/reading/tree.ts (reading mode uses it too); this
// file renders markdown with lib/markdown.ts and maps the output.
// Needs a DOM (jsdom), like markdown.test.ts.

import { renderBlocks } from '../lib/markdown.ts';
import { splitFrontmatter } from '@lumi/lfm/frontmatter';
import { treeOfNodes, type DocTree } from '../lib/reading/tree.ts';

export type { Inline, Block, DocTree } from '../lib/reading/tree.ts';

/** Render `src` with the web renderer and map the output to the tree. */
export function webRenderTree(src: string): DocTree {
  const { frontmatter, body } = splitFrontmatter(src);
  const host = document.createElement('div');
  host.innerHTML = renderBlocks(body).map((b) => b.html).join('');
  return { t: 'doc', frontmatter, c: treeOfNodes(Array.from(host.childNodes)) };
}
