// DOM pass over rendered markdown (after {@html}): the bits note
// content must never be able to inject itself — buttons, interactive
// checkboxes, highlighting. Idempotent: run after every update.

export interface EnhanceOptions {
  /** Tasks can be toggled (the user can edit the note). */
  canToggle: boolean;
  /** Load syntax highlighting (lazy chunk). */
  highlight?: boolean;
  /** What the page's `.md-b` children were drawn from, in order: only
   *  its own tasks can be toggled, not those of an embedded note. */
  blocks?: readonly MdBlock[];
}

import type { MdBlock, TaskPlace } from './markdown.ts';
import { enhanceMermaid } from './mermaid.ts';
import { hydrateAttachments } from './attachments/ref.ts';
import { hydrateFavicons } from './favicons.ts';
import te from './i18n/catalog/editor.ts';

let commentTimeline: Promise<typeof import('./comment-timeline.ts')> | null = null;
let highlighter: Promise<typeof import('./code-highlight.ts')> | null = null;

const places = new WeakMap<Element, TaskPlace>();

/** Where the task of a drawn box is in the source; null when it is not a
 *  task of the page. */
export const taskPlaceOf = (box: Element): TaskPlace | null => places.get(box) ?? null;

function placeTasks(root: HTMLElement, blocks: readonly MdBlock[]): void {
  root.querySelectorAll(':scope > .md-b').forEach((el, i) => {
    const tasks = blocks[i]?.tasks;
    for (const box of el.querySelectorAll<HTMLElement>('.md-task[data-task-at]')) {
      const at = box.closest('.md-tx-body') ? null : tasks?.[Number(box.dataset.taskAt)];
      if (at) places.set(box, at);
      else places.delete(box);
    }
  });
}

export function enhanceRendered(root: HTMLElement, opts: EnhanceOptions): void {
  // Task checkboxes: each carries its place in the source; the number is
  // only its name in the page (focus, the panel's cursor).
  // Only the renderer's own carry `md-task` (markdown.ts, TASK_KEY).
  // Status bullets (NON_TASK markers, SPEC-PROJECTS §2) are spans in the
  // same order: they take an index too (the picker reaches them).
  const boxes = root.querySelectorAll<HTMLInputElement>('input.md-task, span.md-task');
  if (opts.blocks) placeTasks(root, opts.blocks);
  boxes.forEach((box, i) => {
    box.dataset.task = String(i);
    const can = opts.canToggle && places.has(box);
    box.tabIndex = can ? 0 : -1;
    const label = (box.parentElement?.textContent ?? '').trim().slice(0, 80);
    if (box.tagName === 'SPAN') {
      box.setAttribute('aria-label', `${box.getAttribute('aria-label')?.split(':')[0] ?? te.md.marker}: ${label}`);
      return;
    }
    if (can) box.removeAttribute('disabled');
    else box.setAttribute('disabled', '');
    box.setAttribute('aria-label', `${box.checked ? te.md.taskDone : te.md.taskTodo}: ${label}`);
  });

  // Duplicate heading ids get a numeric suffix (anchor follows).
  const seen = new Map<string, number>();
  root.querySelectorAll<HTMLElement>('.md-h[id]').forEach((h) => {
    const base = h.id;
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    if (n > 0) {
      h.id = `${base}-${n}`;
      h.querySelector('.md-anchor')?.setAttribute('href', `#${h.id}`);
    }
  });

  // Code blocks: header with language + copy button; highlighting.
  root.querySelectorAll<HTMLElement>('.md-code').forEach((block) => {
    if (!block.querySelector(':scope > .md-code-head')) {
      const head = document.createElement('div');
      head.className = 'md-code-head';
      const lang = document.createElement('span');
      lang.className = 'md-code-lang';
      lang.textContent = block.dataset.lang || 'text';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'md-copy';
      btn.dataset.action = 'copy-code';
      btn.textContent = te.md.copy;
      btn.setAttribute('aria-label', te.md.copyCode);
      btn.setAttribute('data-hint-target', '');
      // Soft-wrap toggle for long lines (view-only state).
      const wrap = document.createElement('button');
      wrap.type = 'button';
      wrap.className = 'md-wrap';
      wrap.dataset.action = 'wrap-code';
      wrap.textContent = te.md.wrap;
      wrap.title = te.md.wrapTitle;
      wrap.setAttribute('aria-pressed', 'false');
      wrap.setAttribute('data-hint-target', '');
      const tools = document.createElement('span');
      tools.className = 'md-code-tools';
      tools.append(wrap, btn);
      head.append(lang, tools);
      block.prepend(head);
    }
    const code = block.querySelector<HTMLElement>('pre > code');
    const lang = block.dataset.lang ?? '';
    if (opts.highlight !== false && code && lang && !code.dataset.hl) {
      code.dataset.hl = 'pending';
      highlighter ??= import('./code-highlight.ts');
      void highlighter
        .then((m) => m.highlightElement(code, lang))
        .then((ok) => { if (code.isConnected) code.dataset.hl = ok ? 'done' : 'none'; })
        .catch(() => { code.dataset.hl = 'none'; });
    }
  });

  // ```mermaid diagrams (mermaid itself is a lazy chunk, loaded only
  // when a block exists; cached results paint synchronously).
  if (root.querySelector('.md-mermaid')) enhanceMermaid(root);

  // Long tables scroll inside their wrapper with a sticky header.
  root.querySelectorAll<HTMLElement>('.md-table').forEach((t) => {
    const rows = t.querySelectorAll('tbody tr').length;
    t.classList.toggle('long', rows > 12);
    if (!t.hasAttribute('tabindex') && t.scrollWidth > t.clientWidth) {
      t.tabIndex = 0;
      t.setAttribute('role', 'region');
      t.setAttribute('aria-label', te.md.tableScroll);
    }
  });

  root.querySelectorAll<HTMLImageElement>('img').forEach((img) => {
    if (!img.closest('a')) img.dataset.zoom = '';
  });

  // Book attachments: blob: URLs through the files API (lazy chunk).
  // Missing chips retry too (the store caches lists and failures, so a
  // re-render costs no request).
  if (root.querySelector('[data-lumi-src]:not([data-lumi-state="ok"]):not([data-lumi-state="loading"])')) hydrateAttachments(root);

  // Site icons before external links (lazy chunk; globe until then).
  hydrateFavicons(root);

  // `[!comment]` callouts read as a timeline (lazy chunk, only when one exists).
  if (root.querySelector('.md-callout[data-callout="comment"]:not([data-cmt])')) {
    commentTimeline ??= import('./comment-timeline.ts');
    void commentTimeline.then((m) => m.enhanceComments(root));
  }
}


/** Text of the code block a copy button belongs to. */
export function codeTextFor(btn: Element): string {
  return btn.closest('.md-code')?.querySelector('pre > code')?.textContent ?? '';
}
