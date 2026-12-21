// Keys of the `projects2` context (SPEC-KEYMAP §4.9, SPEC-PROJECTS-V2 §6):
// a pure state machine, no DOM. The view feeds it every keydown while it
// has focus and runs the commands it owns; the shell commands in the table
// (palette, panes, `Space …`, books) are listed so the table is complete
// and held to spec/vectors/keymap, but the shell still runs them. Held to
// the `projects2` cases by keys.vectors.test.ts.

import { CHORD_TIMEOUT_MS, MAX_COUNT, type KeyLike } from '../shell-keymap.ts';
import { VIEW_IDS, type ViewId } from './types.ts';
import { byDigit } from './nav/views.ts';
import { gotoKeys } from './nav/goto.ts';

export interface P2Command {
  command: string;
  args?: Record<string, unknown>;
  /** A transitional key: the view says what replaced it (`R`). */
  notice?: boolean;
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
  notice?: boolean;
}

const LB: readonly ViewId[] = ['list', 'board'];
/** The views whose body lists issues (Ciclo's columns from N3). */
const ISSUES: readonly ViewId[] = ['list', 'board', 'tree', 'cycle'];
/** Every view with an issue cursor: Relatórios has none (`Tab` refuses). */
const CURSOR: readonly ViewId[] = VIEW_IDS.filter((v) => v !== 'reports');
const RM: readonly ViewId[] = ['roadmap'];
const CY: readonly ViewId[] = ['cycle'];
const RP: readonly ViewId[] = ['reports'];
/** Where `x` / `g t` advance the card's next task (E16): the views with cards and rows. */
const LBC: readonly ViewId[] = ['list', 'board', 'cycle'];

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
  // Ciclo (N3, §6.2, §6.2.1): the picker, new / start / close, planning.
  b('c', 'cycle.pick', undefined, CY),
  b('C', 'cycle.new', undefined, CY),
  b('S', 'cycle.start', undefined, CY),
  b('X', 'cycle.close', undefined, CY),
  b('L', 'cycle.plan', { dir: 'in' }, CY),
  b('>', 'cycle.plan', { dir: 'in' }, CY),
  b('H', 'cycle.plan', { dir: 'out' }, CY),
  b('<', 'cycle.plan', { dir: 'out' }, CY),
  b('J', 'board.card.move', { dir: 'down' }, CY),
  b('K', 'board.card.move', { dir: 'up' }, CY),
  // Relatórios (N3): h / l between charts, t its table.
  b('h', 'project.chart.prev', undefined, RP),
  b('l', 'project.chart.next', undefined, RP),
  b('t', 'project.chart.table', undefined, RP),
  // Lista: h / l fold / unfold the group under the cursor (N5, §7).
  b('h', 'project.fold', { op: 'close' }, ['list']),
  b('l', 'project.fold', { op: 'open' }, ['list']),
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
  b('<Space> u', 'accounts.switch'),
  b('<Space> b', 'books.settings'),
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
  b('<C-w> j', 'pane.focus', { dir: 'down' }),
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
  b('v', 'project.views'),
  b('<Tab>', 'panel.toggle', undefined, CURSOR),
  b('<Tab>', 'refuse', undefined, ['reports']),
  b('<C-w> P', 'panel.toggle'),
  b('<C-w> L', 'panel.dock', { side: 'right' }, undefined, true),
  b('<C-w> H', 'panel.dock', { side: 'left' }, undefined, true),
  b('<C-w> N', 'window.new'),
  b('<Space> w N', 'window.new'),
  // views (the digits are immediate: feed())
  b('] v', 'project.tab.next'),
  // the sprint ruler (§6.2): from any view; a count multiplies
  b('[ c', 'cycle.prev', { n: 1 }),
  b('] c', 'cycle.next', { n: 1 }),
  b('[ C', 'cycle.prev', { n: 6 }),
  b('] C', 'cycle.next', { n: 6 }),
  b('g a', 'cycle.active'),
  b('[ v', 'project.tab.prev'),
  b('<Space> P p', 'project.open', { pick: true }),
  b('<Space> P l', 'project.open', { view: 'list' }),
  b('<Space> P o l', 'project.open', { view: 'list', split: 'vertical' }),
  b('<Space> P b', 'project.open', { view: 'cycle' }),
  b('<Space> P o b', 'project.open', { view: 'cycle', split: 'vertical' }),
  b('<Space> P c', 'project.open', { view: 'cycle' }),
  b('<Space> P o c', 'project.open', { view: 'cycle', split: 'vertical' }),
  b('<Space> P g', 'project.open', { view: 'reports' }),
  b('<Space> P o g', 'project.open', { view: 'reports', split: 'vertical' }),
  b('<Space> P k', 'project.open', { view: 'board' }),
  b('<Space> P o k', 'project.open', { view: 'board', split: 'vertical' }),
  b('<Space> P t', 'project.open', { view: 'tree' }),
  b('<Space> P o t', 'project.open', { view: 'tree', split: 'vertical' }),
  b('<Space> P r', 'project.open', { view: 'roadmap' }),
  b('<Space> P o r', 'project.open', { view: 'roadmap', split: 'vertical' }),
  b('<Space> P v', 'project.open', { view: 'list', scope: 'all' }),
  b('<Space> P o v', 'project.open', { view: 'list', scope: 'all', split: 'vertical' }),
  b('<Space> v s', 'project.note'),
  b('s b', 'project.lens', { lens: 'backlog' }),
  b('s c', 'project.lens', { lens: 'cycle' }),
  b('s m', 'project.lens', { lens: 'mine' }),
  b('s o', 'project.lens', { lens: 'open' }),
  b('s n', 'project.lens', { lens: 'none' }),
  b('s a', 'project.lens', { lens: 'all' }),
  b('s g', 'project.group', { pick: true }),
  b('s s', 'project.filter.save'),
  // hands
  b('H', 'board.card.move', { dir: 'left' }, LB),
  b('L', 'board.card.move', { dir: 'right' }, LB),
  b('J', 'board.card.move', { dir: 'down' }, LB),
  b('K', 'board.card.move', { dir: 'up' }, LB),
  b('<CR>', 'project.item.open', { split: 'none' }),
  b('o', 'project.item.open', { split: 'vertical' }),
  // E16 (SPEC-QUADRO-VIVO §9.1): on list and board cards x / g t advance
  // the card's next task; the tree keeps concluir / reabrir.
  b('x', 'card.advance', undefined, LBC),
  b('g t', 'card.advance', undefined, LBC),
  b('x', 'project.item.toggle'),
  b('X', 'task.cancel'),
  b('C', 'comment.new'),
  b('<Space> t c', 'task.cancel'),
  b('<Space> t r', 'task.recurrence.edit'),
  b('m', 'task.status.pick'),
  b('g S', 'task.status.pick'),
  b('t', 'issue.type', undefined, ISSUES),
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
  // Relatórios is view 6; R stays its alias for one release, with a notice.
  { ...b('R', 'project.tab', { view: 'reports' }), notice: true },
  b('z o', 'project.fold', { op: 'open' }, ISSUES),
  b('z c', 'project.fold', { op: 'close' }, ISSUES),
  b('z a', 'project.fold', { op: 'toggle' }, ISSUES),
  b('J', 'cursor.down', { n: 1 }, RM),
  b('K', 'cursor.up', { n: 1 }, RM),
  b('u', 'history.undo'),
  b('<C-r>', 'history.redo'),
];

/** Commands the view runs itself; the rest belong to the shell. */
export const VIEW_COMMANDS: ReadonlySet<string> = new Set([
  'cursor.down', 'cursor.up', 'cursor.top', 'cursor.bottom', 'scroll.half', 'cursor.left', 'cursor.right',
  'explorer.filter', 'explorer.match.next', 'explorer.match.prev',
  'project.tab', 'project.tab.next', 'project.tab.prev', 'project.views', 'project.lens', 'project.group', 'project.filter.save',
  'board.card.move', 'project.item.open', 'project.item.toggle', 'task.status.pick', 'issue.type', 'issue.projects',
  'issue.parent', 'issue.cycle', 'issue.release', 'project.select', 'project.item.delete', 'project.item.yank',
  'project.item.edit', 'project.item.add', 'project.fold', 'history.undo', 'history.redo',
  'project.zoom', 'project.today', 'project.date.shift', 'panel.toggle', 'panel.focus', 'panel.dock', 'panel.close',
  'card.advance', 'task.cancel', 'comment.new', 'task.recurrence.edit', 'cycle.goto', 'cycle.prev', 'cycle.next', 'cycle.active', 'mode.escape', 'noop', 'refuse',
  'cycle.pick', 'cycle.new', 'cycle.start', 'cycle.close', 'cycle.plan', 'project.chart.prev', 'project.chart.next', 'project.chart.table',
]);

/** The keymap token of a keydown (`<Space>`, `<C-w>`, `<D-k>`, `j`, `J`). */
export function tokenOf(e: KeyLike): string {
  const k = e.key;
  if (k === ' ') return '<Space>';
  if (k === 'Enter') return '<CR>';
  if (k === 'Escape') return '<Esc>';
  // `S-Tab` is `Tab` (SPEC-NAVEGACAO-PROJETOS §3.2).
  if (k === 'Tab') return '<Tab>';
  if (e.altKey && (k === 'ArrowLeft' || k === 'ArrowRight')) return k === 'ArrowLeft' ? '<A-Left>' : '<A-Right>';
  if (e.metaKey && k.length === 1) return `<D-${k.toLowerCase()}>`;
  if (e.ctrlKey && k.length === 1) return `<C-${k.toLowerCase()}>`;
  return k;
}

/** Commands a count repeats (`7j`, `7l`). */
const COUNTED: ReadonlySet<string> = new Set(['cursor.down', 'cursor.up', 'cursor.left', 'cursor.right']);

const pendingText = (seq: string[]): string => seq.map((t) => (t === '<Space>' ? 'Space' : t)).join(' ');

/** What the body has open when `Esc` comes (SPEC-NAVEGACAO-PROJETOS §3.3). */
export interface P2State {
  tab: ViewId;
  panel?: boolean;
  selection?: boolean;
  /** Where the open panel is docked (§3.2): it is the window on that side. */
  dock?: PanelSide;
}

export type PanelSide = 'left' | 'right' | 'bottom';

/** SPEC-NAVEGACAO-PROJETOS §3.2: the docked panel counts as the window on
 *  its side, so a pane move toward it reaches it (`panel.focus`). */
export function towardPanel(res: P2Key | null, st: P2State): P2Key | null {
  const dir = st.panel && res?.command === 'pane.focus' ? (res as P2Command).args?.dir : 0;
  return dir && dir === (st.dock === 'bottom' ? 'down' : (st.dock ?? 'right')) ? { command: 'panel.focus' } : res;
}

export class Projects2Keymap {
  /** The unfinished chord, as the legend shows it ('' = none). */
  get pending(): string {
    return this.go.length ? (gotoKeys(this.go) as { text: string }).text : this.buf.length ? pendingText(this.buf) : '';
  }
  private buf: string[] = [];
  /** The `g`-digits sequence (`g42`), while one is being typed. */
  private go: string[] = [];
  private at = 0;
  private count = '';

  constructor(private now: () => number = () => Date.now()) {}

  reset(): void {
    this.buf = [];
    this.go = [];
    this.count = '';
  }

  /** The count typed so far (`12` of `12j`). */
  get typedCount(): string {
    return this.count;
  }

  private candidates(tab: ViewId, panel: boolean): Binding[] {
    return TABLE.filter((x) => (!x.tab || x.tab.includes(tab)) && (!x.panel || panel));
  }

  feed(e: KeyLike, st: P2State = { tab: 'board' }): P2Key | null {
    if (this.buf.length && this.now() - this.at >= CHORD_TIMEOUT_MS) this.buf = [];
    const tok = tokenOf(e);
    if (['Shift', 'Control', 'Alt', 'Meta'].includes(tok)) return null;
    // `g` + digits + Enter jumps to a cycle (D4): before any digit handling.
    if (this.go.length || (this.buf.length === 1 && this.buf[0] === 'g' && /^[1-9]$/.test(tok))) {
      const r = gotoKeys([...(this.go.length ? this.go : this.buf), tok]);
      this.buf = [];
      this.go = r.result === 'pending' ? [...(this.go.length ? this.go : ['g']), tok] : [];
      if (r.result === 'pending') return { command: 'pending', pending: r.text };
      if (r.result === 'goto') return { command: 'cycle.goto', args: { n: r.n } };
      if (r.result === 'cancel') return { command: 'noop' };
      // drop: the key runs alone
    }
    // Digits: 1–6 pick a view at once; 7–9 start a count, later digits continue it (E12).
    if (this.buf.length === 0 && /^[0-9]$/.test(tok) && !e.ctrlKey && !e.metaKey) {
      if (this.count !== '' || /^[7-9]$/.test(tok)) {
        this.count = (this.count + tok).slice(0, String(MAX_COUNT).length);
        return { command: 'pending', pending: this.count };
      }
      const v = byDigit(Number(tok));
      return v ? { command: 'project.tab', args: { view: v } } : null;
    }
    // The Esc ladder of the body: the selection, then the panel, then nothing (consumed).
    if (tok === '<Esc>') {
      const chord = this.buf.length > 0 || this.count !== '';
      this.reset();
      if (chord) return { command: 'noop' };
      return { command: st.selection ? 'mode.escape' : st.panel ? 'panel.close' : 'noop' };
    }
    const typed = this.count !== '';
    const n = this.count === '' ? 1 : Math.min(MAX_COUNT, Number(this.count));
    const res = this.step(tok, st.tab, !!st.panel);
    if (res?.command === 'pending') return res;
    this.count = '';
    if (res && COUNTED.has(res.command) && n > 1) return { ...res, args: { ...(res as P2Command).args, n } };
    // `91c`: the picker's jump (§6.2), the same as `g91⏎`.
    if (res?.command === 'cycle.pick' && typed) return { command: 'cycle.pick', args: { n } };
    // `7]c`: a count multiplies the ruler step.
    if (res && /^cycle\.(prev|next)$/.test(res.command) && n > 1) return { ...res, args: { n: n * Number((res as P2Command).args?.n ?? 1) } };
    return towardPanel(res, st);
  }

  private step(tok: string, tab: ViewId, panel: boolean): P2Key | null {
    const cs = this.candidates(tab, panel);
    const seq = [...this.buf, tok];
    const hit = cs.find((x) => x.seq.length === seq.length && x.seq.every((t, i) => t === seq[i]));
    if (hit) {
      this.buf = [];
      // `Tab` opens the panel, then moves focus into / out of it.
      if (hit.command === 'panel.toggle' && hit.seq[0] === '<Tab>' && panel) return { command: 'panel.focus' };
      return { command: hit.command, ...(hit.args ? { args: hit.args } : {}), ...(hit.notice ? { notice: true } : {}) };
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
