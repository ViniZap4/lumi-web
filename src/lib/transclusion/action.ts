// `use:transcludeIn={{ host, self, key }}` — fills note embeds inside an
// element whose HTML comes from {@html} (Kanban cards, canvas nodes).
// The transclusion chunk loads only when the element holds a note embed;
// `key` (the HTML, the host version…) re-runs the pass when it changes.
// Embeds here take the card scale (SPEC-QUADRO-VIVO §11 compact embeds).

import type { TranscludeHost, TNote } from './transclude.ts';
import { hydrateAttachments } from '../attachments/ref.ts';
import { hydrateFavicons } from '../favicons.ts';
import { decorateHostLinks } from '../link-kind.ts';

export interface TranscludeArg {
  host: TranscludeHost | undefined;
  self: TNote | null;
  key: unknown;
}

let mod: Promise<typeof import('./transclude.ts')> | null = null;

function run(node: HTMLElement, a: TranscludeArg): void {
  const host = a.host;
  // Book attachments in the same {@html} (cards, nodes): blob URLs.
  queueMicrotask(() => {
    if (node.isConnected && node.querySelector('[data-lumi-src]:not([data-lumi-state="ok"]):not([data-lumi-state="loading"])')) hydrateAttachments(node);
    if (node.isConnected) hydrateFavicons(node);
  });
  if (!host) return;
  // Internal link kind icons (SPEC-CORES-TIPOS §8): Kanban cards, canvas nodes.
  if (node.querySelector('a[href]')) decorateHostLinks(node, host, a.self);
  queueMicrotask(() => {
    if (!node.isConnected || !node.querySelector('.md-embed-note[data-wiki]')) return;
    mod ??= import('./transclude.ts');
    void mod.then((m) => m.transclude(node, host, a.self, { card: true, enhance: (el) => void import('../rendered-enhance.ts').then((r) => r.enhanceRendered(el, { canToggle: false })) })).then(() => decorateHostLinks(node, host, a.self));
  });
}

export function transcludeIn(node: HTMLElement, arg: TranscludeArg) {
  let cur = arg;
  run(node, cur);
  return {
    update(next: TranscludeArg) {
      if (next.key === cur.key && next.host === cur.host && next.self === cur.self) return;
      cur = next;
      run(node, cur);
    },
  };
}
