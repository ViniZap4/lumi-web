// Embed editing UI (LFM 1.1 §3.14): hover an embed → a small toolbar
// (align left/center/right, size presets) and a corner handle to drag
// the width (snaps to 10 px, shows the width while dragging). Shared by
// the reader / split preview (MarkdownView) and Live Preview widgets.
//
// The UI never edits text itself: every gesture ends in exactly one
// `commit(patch)`; the host turns it into one minimal ranged change of
// the parameter run (@lumi/lfm/embed-params planParamChange) in one
// transaction, so one undo reverts it.

import { dimFromAttr, type Align, type EmbedParams } from '@lumi/lfm/embed-params';
import { SIZE_PRESETS, draggedSize, snapWidth, type ParamPatch } from './embed-edit.ts';
import te from './i18n/catalog/editor.ts';
import tes from './i18n/catalog/editorShell.ts';

export interface EmbedToolsHost {
  /** Apply one gesture's patch to the embed `el` stands for. */
  commit(el: HTMLElement, patch: ParamPatch): void;
}

const ALIGN_BUTTONS: readonly { align: Align; label: string; glyph: string }[] = [
  { align: 'left', get label() { return tes.table.alignLeft; }, glyph: '⇤' },
  { align: 'center', get label() { return tes.table.alignCenter; }, glyph: '↔' },
  { align: 'right', get label() { return tes.table.alignRight; }, glyph: '⇥' },
];

/** The params an embed element was rendered with (data-w / data-h /
 *  md-align-* — the renderer's own validated output). */
export function renderedParams(el: HTMLElement): EmbedParams {
  const out: EmbedParams = {};
  const w = dimFromAttr(el.getAttribute('data-w'));
  const h = dimFromAttr(el.getAttribute('data-h'));
  if (w) out.width = w;
  if (h) out.height = h;
  const a = /\bmd-align-(left|center|right)\b/.exec(el.className);
  if (a) out.align = a[1] as Align;
  return out;
}

function button(cls: string, label: string, text: string): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = cls;
  b.title = label;
  b.setAttribute('aria-label', label);
  b.setAttribute('data-hint-target', '');
  b.textContent = text;
  return b;
}

/** Add the toolbar and the resize handle to `el` (idempotent). */
export function attachEmbedTools(el: HTMLElement, host: EmbedToolsHost): void {
  if (el.querySelector(':scope > .md-embed-tools')) return;
  el.classList.add('md-embed-editable');
  const params = () => renderedParams(el);

  const bar = document.createElement('span');
  bar.className = 'md-embed-tools';
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', te.embed.toolbar);
  for (const a of ALIGN_BUTTONS) {
    const b = button('md-embed-tool', a.label, a.glyph);
    b.dataset.align = a.align;
    b.setAttribute('aria-pressed', String(params().align === a.align));
    b.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      // The active alignment again → back to the default placement.
      host.commit(el, { align: params().align === a.align ? null : a.align });
    });
    bar.append(b);
  }
  const sep = document.createElement('span');
  sep.className = 'md-embed-tools-sep';
  sep.setAttribute('aria-hidden', 'true');
  bar.append(sep);
  for (const p of SIZE_PRESETS) {
    const b = button('md-embed-tool', p.size ? `Tamanho ${p.label} (${p.size}${/%$/.test(p.size) ? '' : ' px'})` : 'Tamanho original', p.label);
    b.dataset.size = p.id;
    b.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      host.commit(el, { size: p.size });
    });
    bar.append(b);
  }

  const handle = document.createElement('span');
  handle.className = 'md-embed-handle';
  handle.setAttribute('aria-hidden', 'true');
  handle.title = te.embed.resize;
  const badge = document.createElement('span');
  badge.className = 'md-embed-width';
  badge.setAttribute('aria-live', 'polite');

  handle.addEventListener('pointerdown', (e) => startDrag(e, el, handle, badge, params(), host));
  el.append(bar, handle, badge);
}

function measureOf(el: HTMLElement): number {
  const parent = el.parentElement;
  const w = parent ? parent.getBoundingClientRect().width : 0;
  return w > 0 ? w : 10000;
}

function startDrag(e: PointerEvent, el: HTMLElement, handle: HTMLElement, badge: HTMLElement, before: EmbedParams, host: EmbedToolsHost): void {
  if (e.button !== 0) return;
  e.preventDefault();
  e.stopPropagation();
  const startX = e.clientX;
  const startW = el.getBoundingClientRect().width || 0;
  const align = before.align ?? (el.classList.contains('md-embed-image') ? 'center' : 'left');
  // A centred embed grows on both sides; a right-aligned one leftwards.
  const sign = align === 'center' ? 2 : align === 'right' ? -1 : 1;
  const max = measureOf(el);
  const prevWidth = el.style.width;
  let width = snapWidth(startW, max);
  let moved = false;
  try {
    handle.setPointerCapture?.(e.pointerId);
  } catch {
    /* synthetic pointers */
  }
  el.classList.add('md-embed-dragging');
  const show = () => {
    el.style.width = `${width}px`;
    badge.textContent = `${width} px`;
  };
  show();
  const move = (ev: PointerEvent) => {
    moved = true;
    width = snapWidth(startW + (ev.clientX - startX) * sign, max);
    show();
  };
  const end = (commit: boolean) => {
    handle.removeEventListener('pointermove', move);
    handle.removeEventListener('pointerup', up);
    handle.removeEventListener('pointercancel', cancel);
    window.removeEventListener('keydown', key, true);
    el.classList.remove('md-embed-dragging');
    badge.textContent = '';
    if (commit && moved) {
      host.commit(el, { size: draggedSize(width, before) });
    } else {
      el.style.width = prevWidth;
    }
  };
  const up = () => end(true);
  const cancel = () => end(false);
  const key = (ev: KeyboardEvent) => {
    if (ev.key !== 'Escape') return;
    ev.preventDefault();
    ev.stopPropagation();
    end(false);
  };
  handle.addEventListener('pointermove', move);
  handle.addEventListener('pointerup', up);
  handle.addEventListener('pointercancel', cancel);
  window.addEventListener('keydown', key, true);
}

/** `occurrence` of `el` among the rendered embeds with the same source
 *  (`data-er`) under `root`, in document order — matches
 *  @lumi/lfm/embed-params planEmbedPatch. */
export function embedOccurrence(root: ParentNode, el: HTMLElement): number {
  const raw = el.getAttribute('data-er');
  if (raw == null) return -1;
  let n = 0;
  for (const x of Array.from(root.querySelectorAll<HTMLElement>('[data-er]'))) {
    if (x === el) return n;
    if (x.getAttribute('data-er') === raw) n++;
  }
  return -1;
}

/** Reader / split preview: tools on every block embed under `root`. */
export function enhanceEmbeds(root: HTMLElement, onedit: (raw: string, occurrence: number, patch: ParamPatch) => void): void {
  root.querySelectorAll<HTMLElement>('.md-embed[data-er]').forEach((el) => {
    attachEmbedTools(el, {
      commit(target, patch) {
        const raw = target.getAttribute('data-er') ?? '';
        const occ = embedOccurrence(root, target);
        if (occ >= 0) onedit(raw, occ, patch);
      },
    });
  });
}
