// Editing a rendered GFM table in place (Live Preview widget and the
// reader). A click on a cell swaps its rendered inline markdown for an
// <input> holding the cell's source; Tab / Shift-Tab / Enter / arrows
// move between cells, Esc leaves. A small menu (the ⋯ handle on a
// hovered cell, right-click, or Shift-F10 / the context-menu key in a
// cell) runs the row/column/align/sort commands.
//
// The grid never writes text itself: it asks its host to run a planner
// from lib/table-ops.ts against the CURRENT document, so edits are
// minimal ranged ops and a collaborator's change elsewhere in the
// table is never overwritten. Hosts:
// - Live (live-preview.ts): every input event is a CodeMirror
//   transaction (one undo unit per cell visit); remote edits re-render
//   the other cells and leave the caret alone.
// - Reader (MarkdownView): the cell is written when the caret leaves
//   it (Tab, Enter, arrows, Esc, blur), through a live session.
//
// DOM only; no framework. Labels are pt-BR (UI copy).

import '../styles/table-grid.css';
import { escapeCellText, invertEdits, linesEdits, moveCell, parseTable, planCommand, setCell, TABLE_MENU, type TableCommand, type TableModel, type TablePlan } from './table-ops.ts';
import { fmt } from './i18n/core.svelte.ts';
import tes from './i18n/catalog/editorShell.ts';

export interface GridHost {
  /** Typing reaches the source on every input (Live) or when the caret
   *  leaves the cell (reader). */
  readonly live: boolean;
  /** The table as it is now in the document (null: gone / not editable). */
  current(): { text: string; table: TableModel } | null;
  /** Plan against the current document and apply. True when an edit
   *  was made (the reader then re-renders and re-attaches the grid). */
  run(plan: (text: string, t: TableModel) => TablePlan | null, unit: object): boolean;
  /** Esc: leave the grid (give the keyboard back). */
  leave(): void;
  /** ⌘Z / ⇧⌘Z inside a cell (Live: the session's undo). */
  undo?(redo: boolean): boolean;
  /** "Editar o código": show the table's source. */
  source?(): void;
}

export type Caret = 'start' | 'end' | 'all';

interface Active {
  row: number;
  col: number;
  cell: HTMLTableCellElement;
  input: HTMLInputElement;
  saved: string;
  /** Source text when the visit started (reader: write only on change). */
  initial: string;
  unit: object;
}

const grids = new WeakMap<HTMLElement, TableGrid>();

/** The grid attached to `root`, if any. */
export function gridOf(root: HTMLElement): TableGrid | undefined {
  return grids.get(root);
}

/** Cells of a rendered table by (row, col): row 0 = header. */
function cellEl(table: HTMLTableElement, row: number, col: number): HTMLTableCellElement | null {
  return table.rows[row]?.cells[col] ?? null;
}

function posOf(cell: HTMLTableCellElement): { row: number; col: number } {
  const tr = cell.parentElement as HTMLTableRowElement;
  return { row: tr.rowIndex, col: cell.cellIndex };
}

/** The rendered table has the model's shape (marked and lezer agree). */
export function gridMatches(table: HTMLTableElement, t: TableModel): boolean {
  return table.rows.length === 1 + t.body.length && (table.rows[0]?.cells.length ?? 0) === t.cols;
}

export class TableGrid {
  private active: Active | null = null;
  private menu: HTMLElement | null = null;
  private handle: HTMLButtonElement | null = null;
  private hover: HTMLTableCellElement | null = null;
  private composing = false;
  private moving = false;

  constructor(readonly root: HTMLElement, private host: GridHost) {
    grids.set(root, this);
    root.classList.add('md-grid');
    root.addEventListener('mouseover', this.onOver);
    root.addEventListener('mouseleave', this.onLeave);
    root.addEventListener('contextmenu', this.onContext);
  }

  get table(): HTMLTableElement | null {
    return this.root.querySelector('table');
  }

  get editing(): { row: number; col: number } | null {
    return this.active ? { row: this.active.row, col: this.active.col } : null;
  }

  /** Start editing (row, col). False when the cell does not exist. */
  activate(row: number, col: number, caret: Caret = 'end', model?: TableModel | null): boolean {
    const table = this.table;
    const t = model ?? this.host.current()?.table;
    if (!table || !t) return false;
    const cell = cellEl(table, row, col);
    if (!cell) return false;
    this.deactivate();
    const src = cellSource(t, row, col);
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'md-grid-input';
    input.value = src;
    input.spellcheck = true;
    input.setAttribute('aria-label', row === 0 ? fmt(tes.table.cellHeader, { col: col + 1 }) : fmt(tes.table.cell, { row, col: col + 1 }));
    const saved = cell.innerHTML;
    cell.classList.add('md-grid-active');
    cell.textContent = '';
    cell.append(input);
    this.active = { row, col, cell, input, saved, initial: src, unit: {} };
    input.addEventListener('input', this.onInput);
    input.addEventListener('keydown', this.onKey);
    input.addEventListener('blur', this.onBlur);
    input.addEventListener('compositionstart', this.onCompStart);
    input.addEventListener('compositionend', this.onCompEnd);
    input.focus({ preventScroll: false });
    const n = input.value.length;
    if (caret === 'start') input.setSelectionRange(0, 0);
    else if (caret === 'all') input.select();
    else input.setSelectionRange(n, n);
    return true;
  }

  /** Stop editing; the reader host writes a changed cell here. */
  deactivate(write = true): void {
    const a = this.active;
    if (!a) return;
    this.active = null;
    a.input.removeEventListener('input', this.onInput);
    a.input.removeEventListener('keydown', this.onKey);
    a.input.removeEventListener('blur', this.onBlur);
    a.input.removeEventListener('compositionstart', this.onCompStart);
    a.input.removeEventListener('compositionend', this.onCompEnd);
    const value = a.input.value;
    a.cell.classList.remove('md-grid-active');
    a.cell.innerHTML = this.fresh?.(a.row, a.col) ?? a.saved;
    if (write && !this.host.live && value !== a.initial) this.write(a, value);
  }

  /** Live: the widget re-rendered (`html` = the new table HTML, `model`
   *  its source parsed). The cell being edited keeps its input and
   *  caret; the others update. */
  refresh(html: string, model: TableModel | null): void {
    const table = this.table;
    if (!table) {
      this.root.innerHTML = html;
      return;
    }
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    const next = tpl.content.querySelector('table');
    if (!next) {
      this.deactivate(false);
      this.root.innerHTML = html;
      return;
    }
    this.fresh = (r, c) => cellEl(next, r, c)?.innerHTML ?? null;
    const a = this.active;
    const sameShape = next.rows.length === table.rows.length && Array.from(next.rows).every((tr, i) => tr.cells.length === table.rows[i].cells.length);
    if (!sameShape) {
      // Rows or columns changed under us: rebuild, then put the input
      // back where it was (focus and caret restored).
      const sel = a ? [a.input.selectionStart ?? 0, a.input.selectionEnd ?? 0] : null;
      const at = a ? { row: a.row, col: a.col } : null;
      const keep = a ? a.input.value : null;
      this.deactivate(false);
      table.replaceWith(next);
      if (at && keep !== null && this.activate(at.row, at.col, 'end', model)) {
        this.syncActive(keep, sel, model);
      }
      return;
    }
    // Same shape: patch cells and alignment in place.
    for (let r = 0; r < next.rows.length; r++) {
      const src = next.rows[r];
      const dst = table.rows[r];
      for (let c = 0; c < src.cells.length; c++) {
        const d = dst.cells[c];
        const s = src.cells[c];
        if (d.getAttribute('align') !== s.getAttribute('align')) {
          const al = s.getAttribute('align');
          if (al) d.setAttribute('align', al);
          else d.removeAttribute('align');
        }
        if (a && a.cell === d) continue;
        if (d.innerHTML !== s.innerHTML) d.innerHTML = s.innerHTML;
      }
    }
    if (a) this.syncActive(a.input.value, null, model);
  }

  /** Rendered HTML of a cell from the latest refresh (Live). */
  private fresh: ((row: number, col: number) => string | null) | null = null;

  /** A remote change reached the cell being edited: adopt it. */
  private syncActive(local: string, sel: number[] | null, model: TableModel | null): void {
    const a = this.active;
    if (!a || !model) return;
    const src = cellSource(model, a.row, a.col);
    if (escapeCellText(local).trim() === src) {
      if (a.input.value !== local) a.input.value = local;
    } else if (!this.composing) {
      const start = a.input.selectionStart ?? src.length;
      a.input.value = src;
      const p = Math.min(start, src.length);
      a.input.setSelectionRange(p, p);
    }
    if (sel) a.input.setSelectionRange(Math.min(sel[0], a.input.value.length), Math.min(sel[1], a.input.value.length));
  }

  destroy(): void {
    this.deactivate(false);
    this.closeMenu();
    this.handle?.remove();
    this.root.removeEventListener('mouseover', this.onOver);
    this.root.removeEventListener('mouseleave', this.onLeave);
    this.root.removeEventListener('contextmenu', this.onContext);
    grids.delete(this.root);
  }

  // ---- writing ------------------------------------------------------------------

  private write(a: Pick<Active, 'row' | 'col' | 'unit'>, value: string): void {
    const v = escapeCellText(value).trim();
    this.host.run((text, t) => setCell(text, t, a.row, a.col, v), a.unit);
  }

  /** Leave the cell for (row, col) by `dir` (Tab/Enter re-align). */
  private go(dir: 'next' | 'prev' | 'down'): void {
    const a = this.active;
    if (!a) return;
    const value = a.input.value;
    const changed = value !== a.initial;
    const { row, col } = a;
    this.moving = true;
    try {
      this.deactivate(false);
      const v = escapeCellText(value).trim();
      const out: { target: { row: number; col: number } | null } = { target: null };
      const changedDoc = this.host.run((text, t) => {
        // Reader: the cell's text and the move are one write.
        let base = text;
        let tt: TableModel | null = t;
        if (changed && !this.host.live) {
          const p = setCell(text, t, row, col, v);
          base = applyEdits(text, p.edits);
          tt = reparse(base, t);
          if (!tt) return null;
        }
        const p = moveCell(base, tt, row, col, dir);
        out.target = p.cursor ? { row: p.cursor.row, col: p.cursor.col } : null;
        if (base === text) return p;
        return combine(text, t, base, p);
      }, {});
      if (out.target) this.afterRun(out.target, 'end', changedDoc);
    } finally {
      this.moving = false;
    }
  }

  /** Arrows: move without re-aligning. */
  private hop(row: number, col: number, caret: Caret): void {
    const a = this.active;
    const table = this.table;
    if (!a || !table || !cellEl(table, row, col)) return;
    this.moving = true;
    try {
      const value = a.input.value;
      const changed = value !== a.initial;
      this.deactivate(false);
      let wrote = false;
      if (changed && !this.host.live) {
        const v = escapeCellText(value).trim();
        wrote = this.host.run((text, t) => setCell(text, t, a.row, a.col, v), a.unit);
      }
      this.afterRun({ row, col }, caret, wrote);
    } finally {
      this.moving = false;
    }
  }

  private afterRun(target: { row: number; col: number }, caret: Caret, wrote: boolean): void {
    // Live: the widget refreshed synchronously; the reader re-attaches
    // through `takePendingActivation` after its re-render.
    if (this.host.live || !wrote) this.activate(target.row, target.col, caret);
    else pending = { ...target, caret };
  }

  // ---- events -------------------------------------------------------------------

  private onInput = (): void => {
    if (this.composing) return;
    const a = this.active;
    if (!a || !this.host.live) return;
    this.write(a, a.input.value);
  };

  private onCompStart = (): void => {
    this.composing = true;
  };

  private onCompEnd = (): void => {
    this.composing = false;
    this.onInput();
  };

  private onBlur = (e: FocusEvent): void => {
    if (this.moving) return;
    const to = e.relatedTarget as Node | null;
    if (to && this.menu?.contains(to)) return;
    this.deactivate();
  };

  private onKey = (e: KeyboardEvent): void => {
    const a = this.active;
    if (!a) return;
    // Keys typed in a cell belong to the cell, not to the editor or
    // the shell keymap.
    e.stopPropagation();
    if (e.isComposing || this.composing) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && (e.key === 'z' || e.key === 'Z') && this.host.undo) {
      e.preventDefault();
      const { row, col } = a;
      this.deactivate(false);
      this.host.undo(e.shiftKey);
      this.activate(row, col);
      return;
    }
    if (mod && e.key === 'y' && this.host.undo) {
      e.preventDefault();
      const { row, col } = a;
      this.deactivate(false);
      this.host.undo(true);
      this.activate(row, col);
      return;
    }
    if (mod || e.altKey) return;
    const table = this.table;
    const rows = table?.rows.length ?? 0;
    const input = a.input;
    const atStart = input.selectionStart === 0 && input.selectionEnd === 0;
    const atEnd = input.selectionStart === input.value.length && input.selectionEnd === input.value.length;
    switch (e.key) {
      case 'Tab':
        e.preventDefault();
        this.go(e.shiftKey ? 'prev' : 'next');
        return;
      case 'Enter':
        e.preventDefault();
        this.go('down');
        return;
      case 'Escape': {
        e.preventDefault();
        this.deactivate();
        this.host.leave();
        return;
      }
      case 'ArrowUp':
        if (a.row > 0) {
          e.preventDefault();
          this.hop(a.row - 1, a.col, 'end');
        }
        return;
      case 'ArrowDown':
        if (a.row + 1 < rows) {
          e.preventDefault();
          this.hop(a.row + 1, a.col, 'end');
        }
        return;
      case 'ArrowLeft':
        if (atStart && a.col > 0) {
          e.preventDefault();
          this.hop(a.row, a.col - 1, 'end');
        }
        return;
      case 'ArrowRight':
        if (atEnd && a.col + 1 < (table?.rows[a.row]?.cells.length ?? 0)) {
          e.preventDefault();
          this.hop(a.row, a.col + 1, 'start');
        }
        return;
      case 'ContextMenu':
        e.preventDefault();
        this.openMenu(a.cell);
        return;
      case 'F10':
        if (e.shiftKey) {
          e.preventDefault();
          this.openMenu(a.cell);
        }
        return;
    }
  };

  private onOver = (e: MouseEvent): void => {
    const cell = (e.target as Element | null)?.closest?.('th, td') as HTMLTableCellElement | null;
    if (!cell || !this.root.contains(cell) || cell === this.hover) return;
    this.hover = cell;
    this.placeHandle(cell);
  };

  private onLeave = (): void => {
    this.hover = null;
    if (this.handle && !this.menu) this.handle.hidden = true;
  };

  private onContext = (e: MouseEvent): void => {
    const cell = (e.target as Element | null)?.closest?.('th, td') as HTMLTableCellElement | null;
    if (!cell || !this.root.contains(cell)) return;
    e.preventDefault();
    e.stopPropagation();
    this.openMenu(cell, { x: e.clientX, y: e.clientY });
  };

  // ---- the ⋯ handle and the menu --------------------------------------------------

  private placeHandle(cell: HTMLTableCellElement): void {
    if (!this.handle) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'md-grid-handle';
      b.textContent = '⋯';
      b.title = tes.table.handleTitle;
      b.setAttribute('aria-label', tes.table.handleLabel);
      b.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (this.hover) this.openMenu(this.hover);
      });
      this.root.append(b);
      this.handle = b;
    }
    const h = this.handle;
    h.hidden = false;
    const rr = this.root.getBoundingClientRect();
    const cr = cell.getBoundingClientRect();
    h.style.left = `${cr.right - rr.left + this.root.scrollLeft - 18}px`;
    h.style.top = `${cr.top - rr.top + this.root.scrollTop + 2}px`;
  }

  openMenu(cell: HTMLTableCellElement, at?: { x: number; y: number }): void {
    this.closeMenu();
    const { row, col } = posOf(cell);
    const m = document.createElement('div');
    m.className = 'md-grid-menu';
    m.setAttribute('role', 'menu');
    m.setAttribute('aria-label', tes.table.menu);
    let group = '';
    const items: HTMLButtonElement[] = [];
    for (const it of TABLE_MENU) {
      if (it.group !== group) {
        group = it.group;
        const g = document.createElement('div');
        g.className = 'md-grid-menu-group';
        g.textContent = group === 'linha' ? tes.table.groupRow : group === 'coluna' ? tes.table.groupCol : tes.table.menu;
        m.append(g);
      }
      if (row === 0 && (it.cmd.id === 'table.row.delete' || it.cmd.id === 'table.row.move' || it.cmd.id === 'table.row.duplicate')) continue;
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'menuitem');
      b.className = 'md-grid-menu-item';
      b.innerHTML = `<span></span><kbd></kbd>`;
      b.firstElementChild!.textContent = it.label;
      b.lastElementChild!.textContent = `␣|${it.key}`;
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', (e) => {
        e.preventDefault();
        this.command(it.cmd, row, col);
      });
      items.push(b);
      m.append(b);
    }
    if (this.host.source) {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'menuitem');
      b.className = 'md-grid-menu-item';
      b.textContent = tes.table.editSource;
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', () => {
        this.closeMenu();
        this.deactivate();
        this.host.source?.();
      });
      items.push(b);
      m.append(b);
    }
    m.addEventListener('keydown', (e) => {
      e.stopPropagation();
      const i = items.indexOf(document.activeElement as HTMLButtonElement);
      if (e.key === 'ArrowDown' || e.key === 'j') {
        e.preventDefault();
        items[(i + 1) % items.length]?.focus();
      } else if (e.key === 'ArrowUp' || e.key === 'k') {
        e.preventDefault();
        items[(i - 1 + items.length) % items.length]?.focus();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.closeMenu();
        this.active?.input.focus();
      } else if (e.key === 'Tab') {
        e.preventDefault();
      }
    });
    this.root.append(m);
    this.menu = m;
    const rr = this.root.getBoundingClientRect();
    const cr = cell.getBoundingClientRect();
    const x = at ? at.x - rr.left : cr.right - rr.left - 12;
    const y = at ? at.y - rr.top : cr.bottom - rr.top;
    m.style.left = `${Math.max(0, x + this.root.scrollLeft)}px`;
    m.style.top = `${Math.max(0, y + this.root.scrollTop)}px`;
    document.addEventListener('mousedown', this.onOutside, true);
    items[0]?.focus({ preventScroll: true });
  }

  closeMenu(): void {
    document.removeEventListener('mousedown', this.onOutside, true);
    this.menu?.remove();
    this.menu = null;
  }

  private onOutside = (e: MouseEvent): void => {
    if (this.menu && !this.menu.contains(e.target as Node)) this.closeMenu();
  };

  private command(cmd: TableCommand, row: number, col: number): void {
    this.closeMenu();
    const a = this.active;
    const value = a?.input.value;
    const changed = !!a && value !== a.initial;
    const keep = a ? { row: a.row, col: a.col } : null;
    this.deactivate(false);
    const out: { target: { row: number; col: number } | null } = { target: null };
    const wrote = this.host.run((text, t) => {
      let base = text;
      let tt: TableModel | null = t;
      if (changed && keep && !this.host.live) {
        base = applyEdits(text, setCell(text, t, keep.row, keep.col, escapeCellText(value!).trim()).edits);
        tt = reparse(base, t);
        if (!tt) return null;
      }
      const p = planCommand(base, tt, row, col, cmd);
      if (!p) return null;
      out.target = p.cursor ? { row: p.cursor.row, col: p.cursor.col } : null;
      return base === text ? p : combine(text, t, base, p);
    }, {});
    if (keep && out.target) this.afterRun(out.target, 'end', wrote);
  }
}

// ---- helpers ----------------------------------------------------------------------

/** The source of (row, col); '' for a cell a short row lacks. */
export function cellSource(t: TableModel, row: number, col: number): string {
  const r = row === 0 ? t.header : t.body[row - 1];
  return r?.cells[col]?.text ?? '';
}

function applyEdits(text: string, edits: TablePlan['edits']): string {
  let out = text;
  for (const e of [...edits].sort((x, y) => y.from - x.from)) out = out.slice(0, e.from) + e.insert + out.slice(e.to);
  return out;
}

function reparse(text: string, t: TableModel): TableModel | null {
  const lines: string[] = [];
  let off = t.from;
  for (;;) {
    const nl = text.indexOf('\n', off);
    const line = text.slice(off, nl < 0 ? text.length : nl);
    if (lines.length >= 2 && (!/\|/.test(line) || /^[ \t]*$/.test(line))) break;
    lines.push(line);
    if (nl < 0) break;
    off = nl + 1;
  }
  return parseTable(lines, t.from);
}

/** Two plans in a row (cell text, then a move) as one plan on `text`. */
function combine(text: string, t: TableModel, mid: string, second: TablePlan): TablePlan {
  const final = applyEdits(mid, second.edits);
  const before = text.slice(t.from, t.to).split('\n');
  const midT = reparse(mid, t)!;
  const after = final.slice(t.from, midT.to + (final.length - mid.length)).split('\n');
  const edits = linesEdits(before, after, t.from);
  return { edits, inverse: invertEdits(text, edits), text: after.join('\n'), cursor: second.cursor };
}

/** Reader: the cell to re-open after the next render. */
let pending: { row: number; col: number; caret: Caret } | null = null;

/** Take (and clear) the reader's pending cell. */
export function takePendingActivation(): { row: number; col: number; caret: Caret } | null {
  const p = pending;
  pending = null;
  return p;
}

/** Reader: remember the cell to open once the table re-renders. */
export function setPendingActivation(p: { row: number; col: number; caret: Caret } | null): void {
  pending = p;
}
