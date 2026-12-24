// The task status picker (SPEC-PROJECTS §2.3; lazy chunk): a small
// popover with the book's statuses (icon, name, `[symbol]`) and the
// three modifiers. Opened by right-click / long-press on a marker and by
// `gS` on a task line in the editor (normal mode). Keyboard: j/k or ↓/↑
// move, Enter picks, Esc / q closes, a status symbol picks that status,
// `!` `?` `*` toggle the modifier, `0` clears it. Plain DOM so the
// reader, the editor, boards and canvases share it.

import t from './i18n/catalog/tasks.ts';
import { fmt } from './i18n/core.svelte.ts';
import { statusName, modifierName } from './task-status-names.ts';
import { TASK_MODIFIERS, type StatusSet } from '@lumi/lfm/status';
import { ensureStatusStyles, iconSVG, iconToken, toneToken } from './task-status-icons.ts';
import type { StatusChange } from './task-status-edit.ts';
import { heldOnce } from './held-key.ts';

export interface PickerOptions {
  /** Viewport point the popover opens at (it flips to stay on screen). */
  x: number;
  y: number;
  set: StatusSet;
  current: { symbol: string; modifier: string };
  /** Restore focus here on close (default: the element focused before). */
  returnFocus?: HTMLElement | null;
}

interface Row {
  el: HTMLElement;
  change: StatusChange;
}

let open: { close: (v: StatusChange | null) => void } | null = null;

/** Closes an open picker (it resolves null). */
export function closeStatusPicker(): void {
  open?.close(null);
}

export function isStatusPickerOpen(): boolean {
  return !!open;
}

/** Opens the picker; resolves with the pick, or null when dismissed. */
export function openStatusPicker(o: PickerOptions): Promise<StatusChange | null> {
  open?.close(null);
  ensureStatusStyles();
  ensurePickerStyles();
  const prev = o.returnFocus ?? (document.activeElement as HTMLElement | null);
  const root = document.createElement('div');
  root.className = 'st-picker';
  root.setAttribute('role', 'listbox');
  root.setAttribute('aria-label', t.picker.label);
  root.tabIndex = -1;
  root.dataset.testid = 'status-picker';

  const rows: Row[] = [];
  const head = (text: string) => {
    const h = document.createElement('div');
    h.className = 'st-picker-head';
    h.textContent = text;
    root.appendChild(h);
  };
  const row = (iconHTML: string, cls: string, name: string, key: string, change: StatusChange, selected: boolean) => {
    const el = document.createElement('div');
    el.className = 'st-picker-row';
    el.setAttribute('role', 'option');
    el.setAttribute('aria-selected', String(selected));
    if (selected) el.classList.add('current');
    const ic = document.createElement('span');
    ic.className = `st-picker-icon ${cls}`;
    ic.innerHTML = iconHTML; // trusted: our own path strings
    const nm = document.createElement('span');
    nm.className = 'st-picker-name';
    nm.textContent = name;
    const k = document.createElement('kbd');
    k.className = 'st-picker-key';
    k.textContent = key;
    el.append(ic, nm, k);
    el.addEventListener('mousedown', (e) => e.preventDefault());
    el.addEventListener('click', () => finish(change));
    root.appendChild(el);
    rows.push({ el, change });
  };

  head(t.picker.status);
  for (const s of o.set.list) {
    const sel = s.symbol === o.current.symbol || (o.current.symbol === 'X' && s.symbol === 'x');
    row(iconSVG(iconToken(s.icon)), `md-st-t-${toneToken(s.tone)}`, statusName(s), `[${s.symbol}]`, { symbol: s.symbol }, sel);
  }
  head(t.picker.modifier);
  for (const m of TASK_MODIFIERS) {
    const on = o.current.modifier === m.symbol;
    row(iconSVG(m.icon), `md-st-t-${m.tone}`, on ? fmt(t.picker.remove, { name: modifierName(m.symbol) }) : modifierName(m.symbol), m.symbol, { modifier: on ? '' : m.symbol }, on);
  }
  if (o.current.modifier) row(iconSVG('cancel'), 'md-st-t-muted', t.picker.noModifier, '0', { modifier: '' }, false);

  let cur = Math.max(0, rows.findIndex((r) => r.el.classList.contains('current')));
  const focusRow = (i: number) => {
    rows[cur]?.el.classList.remove('active');
    cur = (i + rows.length) % rows.length;
    rows[cur].el.classList.add('active');
    rows[cur].el.scrollIntoView?.({ block: 'nearest' });
    root.setAttribute('aria-activedescendant', '');
  };

  let resolve!: (v: StatusChange | null) => void;
  const done = new Promise<StatusChange | null>((r) => (resolve = r));
  const onDown = (e: PointerEvent) => {
    if (!root.contains(e.target as Node)) finish(null);
  };
  function finish(v: StatusChange | null): void {
    if (!open) return;
    open = null;
    document.removeEventListener('pointerdown', onDown, true);
    root.remove();
    prev?.focus?.({ preventScroll: true });
    resolve(v);
  }

  root.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.metaKey || e.ctrlKey || e.altKey || heldOnce(e)) return;
    const k = e.key;
    if (k === 'Escape' || k === 'q') {
      e.preventDefault();
      finish(null);
    } else if (k === 'j' || k === 'ArrowDown') {
      e.preventDefault();
      focusRow(cur + 1);
    } else if (k === 'k' || k === 'ArrowUp') {
      e.preventDefault();
      focusRow(cur - 1);
    } else if (k === 'Enter') {
      e.preventDefault();
      finish(rows[cur].change);
    } else if (k === '!' || k === '?' || k === '*') {
      // Modifier keys win over same-symbol statuses (`[!]`, `[?]`, `[*]`
      // are reachable with j/k or a click).
      e.preventDefault();
      finish({ modifier: o.current.modifier === k ? '' : k });
    } else if (k === '0') {
      e.preventDefault();
      finish({ modifier: '' });
    } else if (k.length === 1 && o.set.known(k === ' ' ? ' ' : k)) {
      e.preventDefault();
      finish({ symbol: k });
    }
  });

  document.body.appendChild(root);
  // Place: below-right of the point, flipped to stay inside the viewport.
  const r = root.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const left = Math.max(8, Math.min(o.x, vw - r.width - 8));
  const top = o.y + r.height + 8 > vh ? Math.max(8, o.y - r.height) : o.y;
  root.style.left = `${left}px`;
  root.style.top = `${top}px`;
  focusRow(cur);
  root.focus({ preventScroll: true });
  setTimeout(() => document.addEventListener('pointerdown', onDown, true), 0);
  open = { close: finish };
  return done;
}

let styled = false;
function ensurePickerStyles(): void {
  if (styled) return;
  styled = true;
  const el = document.createElement('style');
  el.dataset.lumi = 'status-picker';
  el.textContent = `
.st-picker{position:fixed;z-index:400;min-width:13rem;max-height:min(70vh,26rem);overflow:auto;padding:4px;
background:var(--glass-bg-strong,var(--surface-1));-webkit-backdrop-filter:var(--glass-blur);backdrop-filter:var(--glass-blur);
border:1px solid var(--hairline);border-radius:var(--radius,10px);box-shadow:var(--elev-3,0 8px 24px rgba(0,0,0,.3));
font-size:var(--text-sm,13px);color:var(--color-text);outline:none;animation:settle-in var(--spring-snappy-ms,180ms) var(--spring-snappy,ease) both}
.st-picker-head{font-size:var(--text-xs,11px);color:var(--ink-3);padding:6px 8px 2px;text-transform:uppercase;letter-spacing:.04em}
.st-picker-row{display:flex;align-items:center;gap:8px;padding:4px 8px;border-radius:6px;cursor:pointer}
.st-picker-row.active,.st-picker-row:hover{background:var(--color-selected-bg)}
.st-picker-row.current .st-picker-name{font-weight:650}
.st-picker-icon{display:inline-grid;place-content:center;color:var(--st-tone,var(--ink-3))}
.st-picker-name{flex:1}
.st-picker-key{font:500 var(--text-xs,11px)/1 var(--font-mono,ui-monospace,monospace);color:var(--ink-3);background:none;border:0;white-space:pre}
@media (prefers-reduced-motion: reduce){.st-picker{animation:none}}`;
  document.head.appendChild(el);
}
