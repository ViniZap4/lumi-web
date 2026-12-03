// `use:filesIn={key}`: hydrate book attachments (`data-lumi-src`) inside
// an element whose content comes from {@html} or markup outside the
// MarkdownView pass (Kanban cards, canvas nodes). Re-runs when `key`
// changes; the hydrate chunk loads only when something is parked.

import { hydrateAttachments } from './ref.ts';
import { hydrateFavicons } from '../favicons.ts';

function run(node: HTMLElement): void {
  queueMicrotask(() => {
    if (node.isConnected && node.querySelector('[data-lumi-src]:not([data-lumi-state="ok"]):not([data-lumi-state="loading"])')) hydrateAttachments(node);
    if (node.isConnected) hydrateFavicons(node);
  });
}

export function filesIn(node: HTMLElement, key?: unknown) {
  let cur = key;
  run(node);
  return {
    update(next?: unknown) {
      if (next === cur) return;
      cur = next;
      run(node);
    },
  };
}
