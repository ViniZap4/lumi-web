// Keys of the `projects2` context (SPEC-KEYMAP §4.9, SPEC-PROJECTS-V2 §6):
// a pure state machine, no DOM. The view feeds it every keydown while it
// has focus and runs the commands it owns; the shell commands in the table
// (palette, panes, `Space …`, books) are listed so the table is complete
// and held to spec/vectors/keymap, but the shell still runs them. Held to
// the `projects2` cases by keys.vectors.test.ts.

import { CHORD_TIMEOUT_MS, MAX_COUNT, type KeyLike } from '../shell-keymap.ts';
import type { ViewId } from './types.ts';

export interface P2Command {
  command: string;
  args?: Record<string, unknown>;
}
export type P2Key = P2Command | { command: 'pending'; pending: string };

interface Binding {
  seq: string[];
  command: string;
  args?: Record<string, unknown>;
  /** Only on these views (absent: every view). */
  tab?: readonly ViewId[];
  /** Only while the side panel is open. */
  panel?: boolean;
}

const LB: readonly ViewId[] = ['list', 'board'];
const ANY_BUT_ROADMAP: readonly ViewId[] = ['list', 'board', 'tree'];
const RM: readonly ViewId[] = ['roadmap'];

const b = (keys: string, command: string, args?: Record<string, unknown>, tab?: readonly ViewId[], panel?: boolean): Binding => ({ seq: keys.split(' '), command, args, tab, panel });

// Roadmap rows first: a view-scoped binding wins over the general one.
const TABLE: Binding[] = [
  b('-', 'project.zoom', { dir: 'out' }, RM),
  b('+', 'project.zoom', { dir: 'in' }, RM),
  b('t', 'project.today', undefined, RM),
  b('h', 'project.date.shift', { edge: 'both', n: -1 }, RM),
  b('l', 'project.date.shift', { edge: 'both', n: 1 }, RM),
  b('H', 'project.date.shift', { edge: 'end', n: -1 }, RM),
  b('L', 'project.date.shift', { edge: 'end', n: 1 }, RM),
  // the shell
  b('<Space> <Space>', 'palette.open'),
  b('<D-k>', 'palette.open'),
  b('<Space> ;', 'cmdline.open'),
  b(':', 'cmdline.open'),
  b('?', 'help.open'),
  b(',', 'settings.open'),
  b('-', 'explorer.open'),
  b('<Space> e', 'explorer.open'),
  b('g b', 'books.open'),
  b('g s', 'sync.details'),
  b('<Space> z', 'zen.toggle'),
  b('f', 'hints.start'),
  b('F', 'hints.start'),
  b('<C-w> v', 'pane.split', { dir: 'vertical' }),
  b('<C-w> s', 'pane.split', { dir: 'horizontal' }),
  b('<C-w> q', 'pane.close'),
  b('<C-w> o', 'pane.only'),
  b('<C-w> =', 'pane.equalize'),
  b('<C-w> z', 'pane.zoom'),
  b('<C-w> w', 'pane.next'),
  b('<C-w> p', 'pane.prev'),
  b('<C-w> h', 'pane.focus', { dir: 'left' }),
  b('<C-w> l', 'pane.focus', { dir: 'right' }),
  b('<C-h>', 'pane.focus', { dir: 'left' }),
  b('<C-j>', 'pane.focus', { dir: 'down' }),
  b('<C-k>', 'pane.focus', { dir: 'up' }),
  b('<C-l>', 'pane.focus', { dir: 'right' }),
  b('<Space> d a', 'agenda.open'),
  b('<Space> d c', 'calendar.open'),
  b('<Space> d h', 'daily.today'),
  b('<Space> n d', 'daily.today'),
  b('<Space> n t', 'template.new'),
  b('<Space> g h', 'home.open'),
  b('<Space> n p', 'project.new'),
  b('<Space> n s', 'sprint.new'),
  b('<Space> n m', 'milestone.new'),
  b('<Space> n e', 'epic.new'),
  b('<Space> n i', 'issue.new'),
  // motion
  b('j', 'cursor.down', { n: 1 }),
  b('k', 'cursor.up', { n: 1 }),
  b('g g', 'cursor.top'),
  b('G', 'cursor.bottom'),
  b('<C-d>', 'scroll.half', { n: 1 }),
  b('<C-u>', 'scroll.half', { n: -1 }),
  b('h', 'cursor.left'),
  b('l', 'cursor.right'),
  b('/', 'explorer.filter'),
  b('n', 'explorer.match.next'),
  b('N', 'explorer.match.prev'),
  // navigation (SPEC-NAVEGACAO): history, the display toggle, the side
  // panel and new windows; the shell / nav controller run them
  b('<C-o>', 'nav.back'),
  b('<C-i>', 'nav.forward'),
  b('<Space> [', 'nav.back'),
  b('<Space> ]', 'nav.forward'),
  b('<D-[>', 'nav.back'),
  b('<D-]>', 'nav.forward'),
  b('<A-Left>', 'nav.back'),
  b('<A-Right>', 'nav.forward'),
  b('v', 'project.display', { mode: 'next' }, ANY_BUT_ROADMAP),
  b('<Tab>', 'panel.toggle', undefined, ANY_BUT_ROADMAP),
  b('<C-w> P', 'panel.toggle'),
  b('<C-w> L', 'panel.dock', { side: 'right' }, undefined, true),
  b('<C-w> H', 'panel.dock', { side: 'left' }, undefined, true),
  b('<C-w> N', 'window.new'),
  b('<Space> w N', 'window.new'),
  // views
  b('1', 'project.tab', { view: 'list' }),
  b('2', 'project.tab', { view: 'board' }),
  b('3', 'project.tab', { view: 'tree' }),
  b('4', 'project.tab', { view: 'roadmap' }),
  b('] v', 'project.tab.next'),
  b('[ v', 'project.tab.prev'),
  b('<Space> P p', 'project.open', { pick: true }),
  b('<Space> P l', 'project.open', { view: 'list' }),
  b('<Space> P o l', 'project.open', { view: 'list', split: 'vertical' }),
  b('<Space> P b', 'project.open', { view: 'list', lens: 'backlog' }),
  b('<Space> P o b', 'project.open', { view: 'list', lens: 'backlog', split: 'vertical' }),
  b('<Space> P k', 'project.open', { view: 'board' }),
  b('<Space> P o k', 'project.open', { view: 'board', split: 'vertical' }),
  b('<Space> P t', 'project.open', { view: 'tree' }),
  b('<Space> P o t', 'project.open', { view: 'tree', split: 'vertical' }),
  b('<Space> P r', 'project.open', { view: 'roadmap' }),
  b('<Space> P o r', 'project.open', { view: 'roadmap', split: 'vertical' }),
  b('<Space> P v', 'project.open', { view: 'list', scope: 'all' }),
  b('<Space> P o v', 'project.open', { view: 'list', scope: 'all', split: 'vertical' }),
  b('s b', 'project.lens', { lens: 'backlog' }),
  b('s c', 'project.lens', { lens: 'cycle' }),
  b('s m', 'project.lens', { lens: 'mine' }),
  b('s o', 'project.lens', { lens: 'open' }),
  b('s n', 'project.lens', { lens: 'none' }),
  b('s a', 'project.lens', { lens: 'all' }),
  b('s g', 'project.group', { by: 'next' }),
  // hands
  b('H', 'board.card.move', { dir: 'left' }, LB),
  b('L', 'board.card.move', { dir: 'right' }, LB),
  b('J', 'board.card.move', { dir: 'down' }, LB),
  b('K', 'board.card.move', { dir: 'up' }, LB),
  b('<CR>', 'project.item.open', { split: 'none' }),
  b('o', 'project.item.open', { split: 'vertical' }),
  // E16 (SPEC-QUADRO-VIVO §9.1): on list and board cards x / g t advance
  // the card's next task; the tree keeps concluir / reabrir.
  b('x', 'card.advance', undefined, LB),
  b('g t', 'card.advance', undefined, LB),
  b('x', 'project.item.toggle'),
  b('X', 'task.cancel'),
  b('C', 'comment.new'),
  b('<Space> t c', 'task.cancel'),
  b('<Space> t r', 'task.recurrence.edit'),
  b('m', 'task.status.pick'),
  b('g S', 'task.status.pick'),
  b('t', 'issue.type', undefined, ANY_BUT_ROADMAP),
  b('p', 'issue.projects'),
  b('>', 'issue.parent', { action: 'set' }),
  b('<', 'issue.parent', { action: 'clear' }),
  b('c', 'issue.cycle'),
  b('r', 'issue.release'),
  b('V', 'project.select'),
  b('d d', 'project.item.delete'),
  b('y y', 'project.item.yank'),
  b('e', 'project.item.edit'),
  b('a', 'project.item.add'),
  b('A', 'project.item.add', { child: true }),
  b('R', 'project.reports'),
  b('z o', 'project.fold', { op: 'open' }, ANY_BUT_ROADMAP),
  b('z c', 'project.fold', { op: 'close' }, ANY_BUT_ROADMAP),
  b('z a', 'project.fold', { op: 'toggle' }, ANY_BUT_ROADMAP),
  b('J', 'cursor.down', { n: 1 }, RM),
  b('K', 'cursor.up', { n: 1 }, RM),
  b('u', 'history.undo'),
  b('<C-r>', 'history.redo'),
];

/** Commands the view runs itself; the rest belong to the shell. */
export const VIEW_COMMANDS: ReadonlySet<string> = new Set([
  'cursor.down', 'cursor.up', 'cursor.top', 'cursor.bottom', 'scroll.half', 'cursor.left', 'cursor.right',
  'explorer.filter', 'explorer.match.next', 'explorer.match.prev',
  'project.tab', 'project.tab.next', 'project.tab.prev', 'project.lens', 'project.group',
  'board.card.move', 'project.item.open', 'project.item.toggle', 'task.status.pick', 'issue.type', 'issue.projects',
  'issue.parent', 'issue.cycle', 'issue.release', 'project.select', 'project.item.delete', 'project.item.yank',
  'project.item.edit', 'project.item.add', 'project.reports', 'project.fold', 'history.undo', 'history.redo',
  'project.zoom', 'project.today', 'project.date.shift', 'project.display', 'panel.toggle', 'panel.focus', 'panel.dock',
  'card.advance', 'task.cancel', 'comment.new', 'task.recurrence.edit',
]);

/** The keymap token of a keydown (`<Space>`, `<C-w>`, `<D-k>`, `j`, `J`). */
export function tokenOf(e: KeyLike): string {
  const k = e.key;
  if (k === ' ') return '<Space>';
  if (k === 'Enter') return '<CR>';
  if (k === 'Escape') return '<Esc>';
  if (k === 'Tab') return '<Tab>';
  if (e.altKey && (k === 'ArrowLeft' || k === 'ArrowRight')) return k === 'ArrowLeft' ? '<A-Left>' : '<A-Right>';
  if (e.metaKey && k.length === 1) return `<D-${k.toLowerCase()}>`;
  if (e.ctrlKey && k.length === 1) return `<C-${k.toLowerCase()}>`;
  return k;
}

/** Commands a count repeats (`7j`, `3l`). */
const COUNTED: ReadonlySet<string> = new Set(['cursor.down', 'cursor.up', 'cursor.left', 'cursor.right']);
const VIEW_BY_DIGIT: Record<string, ViewId> = { '1': 'list', '2': 'board', '3': 'tree', '4': 'roadmap' };

const pendingText = (seq: string[]): string => seq.map((t) => (t === '<Space>' ? 'Space' : t)).join(' ');

export class Projects2Keymap {
  /** The unfinished chord, as the legend shows it ('' = none). */
  get pending(): string {
    return this.buf.length ? pendingText(this.buf) : '';
  }
  private buf: string[] = [];
  private at = 0;
  private count = '';

  constructor(private now: () => number = () => Date.now()) {}

  reset(): void {
    this.buf = [];
    this.count = '';
  }

  /** The count typed so far (`12` of `12j`). */
  get typedCount(): string {
    return this.count;
  }

  private candidates(tab: ViewId, panel: boolean): Binding[] {
    return TABLE.filter((x) => (!x.tab || x.tab.includes(tab)) && (!x.panel || panel));
  }

  /** A lone `1`–`4` typed on the board waits for a motion (`3l`); when
   *  none follows, the view takes the tab it names (`takeTab`). */
  private tabDigit = '';

  feed(e: KeyLike, st: { tab: ViewId; panel?: boolean } = { tab: 'list' }): P2Key | null {
    if (this.buf.length && this.now() - this.at >= CHORD_TIMEOUT_MS) this.buf = [];
    const tok = tokenOf(e);
    if (['Shift', 'Control', 'Alt', 'Meta'].includes(tok)) return null;
    const lone = this.tabDigit;
    this.tabDigit = '';
    // counts: 5-9 start one (1-4 are views), then any digit; motions take it.
    // On the board 1-4 also start one, resolved by the next key (`3l`).
    if (this.buf.length === 0 && /^[0-9]$/.test(tok) && !e.ctrlKey && !e.metaKey) {
      if (this.count !== '' || /^[5-9]$/.test(tok)) {
        this.count = (this.count + tok).slice(0, String(MAX_COUNT).length);
        return { command: 'pending', pending: this.count };
      }
      if (st.tab === 'board' && /^[1-4]$/.test(tok)) {
        this.count = tok;
        this.tabDigit = tok;
        this.at = this.now();
        return { command: 'pending', pending: tok };
      }
    }
    const n = this.count === '' ? 1 : Math.min(MAX_COUNT, Number(this.count));
    const res = this.step(tok, st.tab, !!st.panel);
    if (res && res.command !== 'pending') {
      this.count = '';
      if (COUNTED.has(res.command) && (n > 1 || lone)) return { command: res.command, args: { ...((res as P2Command).args ?? {}), n } };
      // A lone board digit not followed by a motion is still the tab key.
      if (lone) return { command: 'project.tab', args: { view: VIEW_BY_DIGIT[lone] } };
    } else if (!res) {
      this.count = '';
      if (lone) return { command: 'project.tab', args: { view: VIEW_BY_DIGIT[lone] } };
    }
    return res;
  }

  /** The tab a lone board digit names once its wait expired (null: none). */
  takeTab(): P2Command | null {
    const d = this.tabDigit;
    if (!d) return null;
    this.tabDigit = '';
    this.count = '';
    return { command: 'project.tab', args: { view: VIEW_BY_DIGIT[d] } };
  }

  private step(tok: string, tab: ViewId, panel: boolean): P2Key | null {
    const cs = this.candidates(tab, panel);
    const seq = [...this.buf, tok];
    const hit = cs.find((x) => x.seq.length === seq.length && x.seq.every((t, i) => t === seq[i]));
    if (hit) {
      this.buf = [];
      // `Tab` opens the panel, then moves focus into / out of it.
      if (hit.command === 'panel.toggle' && hit.seq[0] === '<Tab>' && panel) return { command: 'panel.focus' };
      return { command: hit.command, ...(hit.args ? { args: hit.args } : {}) };
    }
    if (cs.some((x) => x.seq.length > seq.length && seq.every((t, i) => t === x.seq[i]))) {
      this.buf = seq;
      this.at = this.now();
      return { command: 'pending', pending: pendingText(seq) };
    }
    const hadPrefix = this.buf.length > 0;
    this.buf = [];
    return hadPrefix ? this.step(tok, tab, panel) : null;
  }
}
