// Command legend (which-key style): the handful of keys that matter in
// the current context, plus completions while a key sequence is
// pending (`g…`, `z…`, a count, the vim leader, an operator).
//
// Pure: the view resolves the context and pending input, this module
// decides what to show. Items are listed in priority order; the
// legend component measures them and shows as many as fit on its one
// line (`fitLegend`), so wide windows get the extras (marks,
// registers, folding, split-preview keys) and narrow ones the core.
// Items with `do` are clickable: the view runs the same action the
// keys would (`shell:<action>`, `vim:<keys>`, `ex:<cmd>`, `app:<id>`).

import { TABLE_MENU, parseTableEx, tableExOf } from './table-commands.ts';
import t from './i18n/catalog/legend.ts';
import { fmt } from './i18n/core.svelte.ts';
import type { messages } from './i18n/catalog/legend.ts';

type LabelKey = keyof typeof messages.label;
type TipKey = keyof typeof messages.tip;

/**
 * A legend item whose label (and tip) read the catalog when shown, so
 * the module-level tables follow the active language (i18n). `n` fills
 * `{n}` in counted labels ("rolar 5").
 */
function li(keys: string, label: LabelKey, opts: { do?: string; tip?: TipKey; n?: string | number } = {}): LegendItem {
  const it = {
    keys,
    get label(): string {
      return opts.n != null ? fmt(t.label[label], { n: opts.n }) : t.label[label];
    },
  } as LegendItem;
  if (opts.do) it.do = opts.do;
  const tip = opts.tip;
  if (tip) Object.defineProperty(it, 'tip', { get: () => t.tip[tip], enumerable: true, configurable: true });
  return it;
}

export type LegendContext =
  /** The empty book (no note open): a quiet backdrop. */
  | 'home'
  | 'reader'
  /** The split preview, focused: a keyboard reader. */
  | 'preview'
  | 'normal'
  | 'insert'
  | 'visual'
  | 'replace'
  | 'palette'
  /** The floating explorer at the books level (accounts → books). */
  | 'books'
  /** The floating explorer overlay (SPEC-PARTE2 §2), files level. */
  | 'float'
  /** A hover preview card opened with `K` (§4). */
  | 'hover'
  /** A JSON canvas has the keyboard (Reading or Edit, §5a/§6). */
  | 'canvas'
  /** A kanban board has the keyboard (Reading or Edit, §5a/§5). */
  | 'board';

export interface LegendItem {
  keys: string;
  label: string;
  /** Action run on click (same as typing the keys). */
  do?: string;
  /** Longer tooltip. */
  tip?: string;
}

export interface LegendExtras {
  /** Vim leader as typed (`<Space>`, `,`, `\`). */
  leader?: string;
  /** Leader mappings: keys AFTER the leader → what they run. */
  leaderMaps?: ReadonlyArray<{ keys: string; rhs: string }>;
  /** Insert-mode escape sequences (`jj`). */
  escapeSequences?: readonly string[];
  /** Editor is in Source mode (split preview keys apply). */
  source?: boolean;
  /** The split preview is showing. */
  split?: boolean;
  /** More than one pane on screen and Ctrl-h/j/k/l pane keys on. */
  panes?: boolean;
  /** Canvas / board mode (SPEC-PARTE2 §5a). Default Reading. */
  structuredMode?: 'read' | 'edit';
}

/** Canvas in Reading: look, never change (SPEC-PARTE2 §5a). */
export const CANVAS_READ_ITEMS: LegendItem[] = [
  // The way in first: what a reader looks for on a canvas.
  li('e i', 'edit', { tip: 'canvasEdit' }),
  li('h j k l', 'pan'),
  li('+ _ 0', 'zoomFit', { tip: 'zoomFit' }),
  li('-', 'explorer', { do: 'app:explorer', tip: 'explorerAnyMode' }),
  li('Tab', 'nextNode'),
  li('⏎ gf', 'open', { tip: 'openNode' }),
  li('⌃w f', 'openSplit'),
  li('f', 'hints', { do: 'app:hints', tip: 'readerHints' }),
  li('space', 'commands', { do: 'shell:palette' }),
  li('?', 'keys', { do: 'shell:help' }),
];

/** Canvas in Edit (SPEC-PARTE2 §6). */
export const CANVAS_EDIT_ITEMS: LegendItem[] = [
  li('a', 'newCard', { tip: 'newTextCard' }),
  li('f', 'addNote'),
  li('H J K L', 'move'),
  li('⏎', 'editOpen'),
  li('d', 'delete'),
  li('c 1-6', 'color'),
  li('u ⌃r .', 'undoRedoRepeat', { tip: 'canvasRepeat' }),
  li('h j k l', 'pan'),
  li('+ _ 0', 'zoomFit', { tip: 'zoomFit' }),
  li('-', 'explorer', { do: 'app:explorer', tip: 'explorerAnyMode' }),
  li('Esc', 'reading', { tip: 'canvasEsc' }),
  li('?', 'keys', { do: 'shell:help' }),
];

/** Board in Reading (SPEC-PARTE2 §5a). */
export const BOARD_READ_ITEMS: LegendItem[] = [
  li('h l', 'lane'),
  li('j k', 'card'),
  li('⏎', 'followLink'),
  li('/', 'filter'),
  li('H L J', 'move', { tip: 'boardMove' }),
  li('x', 'done', { tip: 'boardDone' }),
  li('-', 'explorer', { do: 'app:explorer', tip: 'explorerAnyMode' }),
  li('e i', 'edit', { tip: 'boardEdit' }),
  li('f', 'hints', { do: 'app:hints', tip: 'readerHints' }),
  li('space', 'commands', { do: 'shell:palette' }),
  li('?', 'keys', { do: 'shell:help' }),
];

/** Board in Edit (SPEC-PARTE2 §5). */
export const BOARD_EDIT_ITEMS: LegendItem[] = [
  li('H L J K', 'moveCard'),
  li('a o', 'newCard'),
  li('A', 'newLane'),
  li('⏎ i', 'editCard'),
  li('x', 'done'),
  li('dd', 'delete'),
  li('u ⌃r .', 'undoRedoRepeat', { tip: 'boardRepeat' }),
  li('-', 'explorer', { do: 'app:explorer', tip: 'explorerAnyMode' }),
  li('Esc', 'reading', { tip: 'boardEsc' }),
  li('?', 'keys', { do: 'shell:help' }),
];

/** Completions after `Ctrl-w` (vim window commands). */
export const PANE_W: LegendItem[] = [
  li('v', 'splitRight', { do: 'app:vsplit' }),
  li('s', 'splitBelow', { do: 'app:hsplit' }),
  li('h j k l', 'moveToPane'),
  li('q', 'closePane', { do: 'app:closePane' }),
  li('o', 'onlyThis', { do: 'app:onlyPane' }),
  li('z', 'zoomPane', { do: 'app:zoomPane' }),
  li('=', 'equalize', { do: 'app:equalPanes' }),
  li('f ⏎', 'linkSplit'),
  li('F', 'linkBelow'),
  li('w', 'nextPane', { do: 'app:panes' }),
  li('p', 'prevPane'),
  li('< > + -', 'resize'),
  li('Esc', 'cancel'),
];

/** Floating explorer keys (files level) — the only navigation. Shown
 *  in the explorer's own footer (fitted to its width, clickable) and in
 *  the bottom legend. Priority order: the core moves and opens first,
 *  then file operations, then the extras a wide window has room for.
 *  `fx:` actions are explorer-only (split opens, list moves). */
export const FLOAT_ITEMS: LegendItem[] = [
  li('j k', 'move', { do: 'fx:down', tip: 'floatMove' }),
  li('h l', 'folders', { do: 'shell:parent', tip: 'floatFolders' }),
  li('⏎', 'open', { do: 'shell:open' }),
  li('⌃v', 'right', { do: 'fx:vsplit', tip: 'floatRight' }),
  li('⌃s', 'below', { do: 'fx:hsplit', tip: 'floatBelow' }),
  li('Esc', 'close', { do: 'shell:close', tip: 'floatClose' }),
  li('a', 'new', { do: 'shell:create', tip: 'floatNew' }),
  li('r', 'rename', { do: 'shell:rename', tip: 'floatRename' }),
  li('d', 'delete', { do: 'shell:delete' }),
  li('y p', 'copy', { do: 'shell:yank', tip: 'floatCopy' }),
  li('/', 'filter', { do: 'shell:filter', tip: 'floatFilter' }),
  li('.', 'hidden', { do: 'shell:toggleHidden' }),
  li('s', 'style', { do: 'shell:folderStyle' }),
  li('zp', 'preview', { do: 'shell:togglePreview', tip: 'floatPreview' }),
  li('H L', 'history', { do: 'shell:historyBack', tip: 'floatHistory' }),
  li('gb', 'books', { do: 'shell:picker' }),
  li('?', 'keys', { do: 'shell:help' }),
  li('e', 'edit', { do: 'shell:edit' }),
  li('f', 'hints', { do: 'shell:hints', tip: 'floatHints' }),
  li('gg G', 'topEnd', { do: 'shell:top' }),
  li('⇧F10', 'menu', { do: 'shell:menu', tip: 'floatMenu' }),
  li('R', 'refresh', { do: 'shell:refresh' }),
];

/** The book switcher (the dropdown under the book chip; also the full
 *  books manager). pt-BR like the rest of the books surfaces. */
export const BOOKS_ITEMS: LegendItem[] = [
  li('j k', 'move', { tip: 'booksMove' }),
  li('⏎ l', 'openBook'),
  li('p', 'people'),
  li('o', 'beside', { tip: 'booksBeside' }),
  li('Tab', 'list', { tip: 'booksTab' }),
  li('Esc', 'close', { tip: 'booksEsc' }),
  li('g1–9', 'bookN'),
  li('[ ]', 'prevNext'),
  li('a', 'newBook'),
  li('f', 'hints'),
  li('q', 'close'),
];

/** The explorer's filter field is focused (files or books). */
export const FILTER_ITEMS: LegendItem[] = [
  // The "key" here is a word ("type"), so it is translated too.
  { get keys() { return t.label.typeKeys; }, get label() { return t.label.filter; } } as LegendItem,
  li('↑ ↓', 'move'),
  li('⏎', 'keepFilter', { do: 'fx:filterKeep' }),
  li('Esc', 'clear', { do: 'fx:filterClear' }),
  li('n N', 'nextPrev'),
];

/** The new / rename prompt is open. */
export const PROMPT_ITEMS: LegendItem[] = [
  li('⏎', 'confirm', { do: 'fx:promptSubmit' }),
  li('Esc', 'cancel', { do: 'fx:promptCancel' }),
  li('name/', 'folder'),
  li('dir/name', 'moveCreateFolder'),
  li('.canvas', 'canvas'),
];

/** The delete confirmation is open. */
export const CONFIRM_ITEMS: LegendItem[] = [
  li('y ⏎', 'delete', { do: 'fx:confirmYes' }),
  li('n Esc', 'keep', { do: 'fx:confirmNo' }),
];

export type ExplorerLegendState = 'files' | 'filter' | 'prompt' | 'confirm';

/** Footer legend of the floating explorer for its current state. */
export function explorerLegend(state: ExplorerLegendState): LegendItem[] {
  switch (state) {
    case 'filter': return FILTER_ITEMS;
    case 'prompt': return PROMPT_ITEMS;
    case 'confirm': return CONFIRM_ITEMS;
    default: return FLOAT_ITEMS;
  }
}

/** Hover card keys (opened with `K`). */
export const HOVER_ITEMS: LegendItem[] = [
  li('j k', 'scroll'),
  li('⏎', 'open'),
  li('v', 'openRight'),
  li('s', 'openBelow'),
  li('d u', 'halfPage'),
  li('g G', 'topEnd'),
  li('Esc q', 'close'),
];

const PANES_ITEM: LegendItem = li('⌃h ⌃l', 'panes', { do: 'app:panes', tip: 'panes' });

const ZOOM_ITEM: LegendItem = li('⌃w z', 'zoom', { do: 'app:zoomPane', tip: 'zoom' });

const PREVIEW_ITEMS: LegendItem[] = [
  li('j k', 'scroll', { do: 'preview:down' }),
  li('d u', 'halfPage', { do: 'preview:halfDown' }),
  li('{ }', 'heading', { do: 'preview:nextHeading', tip: 'previewHeading' }),
  li('/', 'find', { do: 'preview:find', tip: 'previewFind' }),
  li('f', 'hints', { do: 'app:hints', tip: 'previewHints' }),
  li('q ⌃h', 'editor', { do: 'preview:back', tip: 'previewBack' }),
  li('y', 'copy', { do: 'preview:yank', tip: 'previewYank' }),
  li('gg G', 'topEnd', { do: 'preview:top' }),
  li('n N', 'nextMatch', { do: 'preview:findNext' }),
  li('⏎ gf', 'openLink', { tip: 'previewOpenLink' }),
  li('K', 'previewLink', { tip: 'previewLink' }),
  li('-', 'explorer', { do: 'app:explorer', tip: 'previewExplorer' }),
  li('space b', 'page'),
  li('⌃w w', 'nextPane', { do: 'app:panes' }),
];

const SHELL_G: LegendItem[] = [
  li('gg', 'top', { do: 'shell:top' }),
  li('ge', 'bottom', { do: 'shell:bottom' }),
  li('gh', 'bookRoot', { do: 'shell:home' }),
  li('gb', 'books', { do: 'shell:picker' }),
  li('g1–9', 'bookN'),
];
const SHELL_Z: LegendItem[] = [
  li('zh', 'bookRoot', { do: 'shell:home' }),
];
const VIM_G: LegendItem[] = [
  li('gg', 'top', { do: 'vim:gg' }),
  li('gj gk', 'displayLine'),
  li('gu gU', 'lowerUpper'),
  li('gv', 'reselect', { do: 'vim:gv' }),
  li('gJ', 'join', { do: 'vim:gJ' }),
];
const VIM_Z: LegendItem[] = [
  li('zz', 'center', { do: 'vim:zz' }),
  li('zt', 'toTop', { do: 'vim:zt' }),
  li('zb', 'toBottom', { do: 'vim:zb' }),
  li('za', 'toggleFold', { do: 'vim:za' }),
  li('zc zo', 'closeOpenFold'),
  li('zM zR', 'foldAll'),
];
const VIM_OPERATOR: LegendItem[] = [
  li('w e b', 'word'),
  li('iw aw', 'innerAWord'),
  li('ip ap', 'paragraph'),
  li('i" i( i[', 'inside'),
  li('$ 0', 'toEndStart'),
  li('j k', 'lines'),
];

const TABLE_RHS = /^:table\b/;

/** Friendly description of a mapping rhs for the leader legend. */
export function describeRhs(rhs: string): string {
  const ex = /^:([A-Za-z][\w-]*)(.*?)(<CR>)?$/i.exec(rhs);
  if (ex) {
    const name = ex[1];
    if (name === 'table') {
      const cmd = parseTableEx(ex[2]);
      const item = cmd && TABLE_MENU.find((it) => tableExOf(it.cmd) === tableExOf(cmd));
      if (item) return item.label.toLowerCase();
    }
    const known: Record<string, LabelKey> = {
      link: 'insertLink',
      explore: 'explorer',
      zen: 'zen',
      vsplit: 'splitRight',
      split: 'splitBelow',
      only: 'onlyPane',
      zoom: 'zoomPane',
      follow: 'followLink',
      hover: 'previewLink',
      w: 'save',
      write: 'save',
      q: 'close',
      quit: 'close',
      wq: 'close',
      x: 'close',
      settings: 'settings',
      preview: 'liveSource',
      noh: 'clearSearch',
      nohlsearch: 'clearSearch',
    };
    const k = known[name];
    if (k) return t.label[k];
    return `:${name}${ex[2]}`;
  }
  return rhs.length > 14 ? rhs.slice(0, 13) + '…' : rhs;
}

/** Click action for a leader mapping rhs (ex commands only). */
function rhsAction(rhs: string): string | undefined {
  const m = /^:(.+?)(<CR>)?$/i.exec(rhs);
  return m ? `ex:${m[1]}` : undefined;
}

/**
 * Which items fit on one line. `widths[i]` is item i's measured width
 * (priority order), `gap` the space between items, `available` the
 * room for items. Greedy in priority order: an item that does not fit
 * is skipped and smaller, lower-priority ones may still take the
 * remaining room; the result keeps priority order. When something is
 * left out, `reserve` (the overflow marker) is kept free.
 */
export function fitLegend(widths: readonly number[], available: number, gap: number, reserve = 0): { shown: number[]; overflow: boolean } {
  const total = widths.reduce((a, w) => a + w, 0) + gap * Math.max(0, widths.length - 1);
  if (total <= available) return { shown: widths.map((_, i) => i), overflow: false };
  const room = available - reserve - gap;
  const shown: number[] = [];
  let used = 0;
  for (let i = 0; i < widths.length; i++) {
    const need = widths[i] + (shown.length ? gap : 0);
    if (used + need <= room) {
      shown.push(i);
      used += need;
    }
  }
  return { shown, overflow: shown.length < widths.length };
}

export function legendFor(ctx: LegendContext, pending: string | null = null, x: LegendExtras = {}): LegendItem[] {
  const leader = x.leader ?? '\\';
  const pend = pending ?? '';
  if (ctx === 'float') return FLOAT_ITEMS;
  if (ctx === 'books') return BOOKS_ITEMS;
  if (ctx === 'hover') return HOVER_ITEMS;
  if (pend === '⌃w') return PANE_W;
  if (ctx === 'canvas') return x.structuredMode === 'edit' ? CANVAS_EDIT_ITEMS : CANVAS_READ_ITEMS;
  if (ctx === 'board') return x.structuredMode === 'edit' ? BOARD_EDIT_ITEMS : BOARD_READ_ITEMS;

  if (ctx === 'preview') {
    const count = /^(\d+)/.exec(pend)?.[1];
    const chord = pend.replace(/^\d+/, '');
    if (chord === 'g') return [li('gg', 'top', { do: 'preview:top' })];
    if (chord === '[' || chord === ']') return [li('[[', 'previousHeading'), li(']]', 'nextHeading', { do: 'preview:nextHeading' })];
    if (count) return [li(`${count}j`, 'scrollN', { n: count }), li(`${count}}`, 'headingsN', { n: count }), li('Esc', 'cancel')];
    return PREVIEW_ITEMS;
  }

  if (ctx === 'home' || ctx === 'reader') {
    const count = /^(\d+)/.exec(pend)?.[1];
    const chord = pend.replace(/^\d+/, '');
    if (chord === 'g') return ctx === 'reader' ? [...SHELL_G.slice(0, 4), li('gf', 'followLink', { do: 'shell:follow' }), ...SHELL_G.slice(4)] : SHELL_G;
    if (chord === 'z') return SHELL_Z;
    if (count) {
      return ctx === 'home'
        ? [li(`${count}j`, 'downN', { n: count }), li(`${count}k`, 'upN', { n: count }), li('Esc', 'cancel')]
        : [li(`${count}j`, 'scrollN', { n: count }), li(`${count}k`, 'scrollUpN', { n: count })];
    }
    if (ctx === 'home') {
      // The empty book (HOME2, owner 2026-12-03): a quiet backdrop behind
      // the explorer; Esc goes back to Início.
      return [
        li('-', 'explorer', { do: 'app:explorer', tip: 'homeExplorer' }),
        li('Esc', 'home', { do: 'shell:clearOrBack', tip: 'homeEsc' }),
        li('a', 'newNote', { do: 'shell:create' }),
        li('gb', 'books', { do: 'app:books', tip: 'homeBooks' }),
        li('[ ]', 'bookPrevNext', { do: 'shell:nextBook' }),
        li('space', 'commands', { do: 'shell:palette' }),
        li('?', 'keys', { do: 'shell:help' }),
        li('F', 'hints', { do: 'app:hints', tip: 'homeHints' }),
        li('space u', 'accounts', { do: 'app:accounts' }),
        li('H L', 'history', { do: 'shell:historyBack' }),
        li('space ;', 'commandLine', { do: 'shell:command', tip: 'homeCommand' }),
        li('R', 'refresh', { do: 'shell:refresh' }),
        li(',', 'settings', { do: 'shell:settings' }),
      ];
    }
    return [
      li('j k', 'scroll', { do: 'shell:down' }),
      li('d u', 'halfPage', { do: 'shell:halfDown' }),
      li('- h', 'explorer', { do: 'shell:floatExplorer', tip: 'readerExplorer' }),
      li('e i', 'edit', { do: 'shell:edit' }),
      li('gg G', 'topEnd', { do: 'shell:top' }),
      li('q', 'close', { do: 'shell:close', tip: 'readerClose' }),
      li('⌃w v', 'split', { do: 'app:vsplit', tip: 'readerSplit' }),
      li('K', 'previewLink', { do: 'shell:hover', tip: 'readerPreview' }),
      li('gf', 'followLink', { do: 'shell:follow', tip: 'readerFollow' }),
      li('H L', 'backForward', { do: 'shell:historyBack', tip: 'readerHistory' }),
      li('y', 'copy', { do: 'shell:yank' }),
      li('f', 'hints', { do: 'app:hints', tip: 'readerHints' }),
      ...(x.panes ? [PANES_ITEM, ZOOM_ITEM] : []),
      li('space', 'commands', { do: 'shell:palette' }),
      li('?', 'keys', { do: 'shell:help' }),
      li('a r', 'newRename', { do: 'shell:rename', tip: 'readerNewRename' }),
      li('gb', 'books', { do: 'app:books' }),
      li('space u', 'accounts', { do: 'app:accounts' }),
      li('⌘E', 'edit', { do: 'shell:edit' }),
      li('space ;', 'command', { do: 'shell:command', tip: 'homeCommand' }),
      li('[ ]', 'bookPrevNext', { do: 'shell:nextBook' }),
      li(',', 'settings', { do: 'shell:settings' }),
    ];
  }

  if (ctx === 'normal' || ctx === 'visual') {
    if (pend === leader || pend === '<leader>') {
      // The table group (`<leader>|…`, SPEC-KEYMAP §4.2) shows as one item.
      const all = x.leaderMaps ?? [];
      const maps: LegendItem[] = all
        .filter((m) => !TABLE_RHS.test(m.rhs))
        .map((m) => ({ keys: leader + m.keys, label: describeRhs(m.rhs), do: rhsAction(m.rhs) }));
      if (all.some((m) => TABLE_RHS.test(m.rhs))) maps.push(li(`${leader}|`, 'tableMenu'));
      // The same map can be there for two modes: one key is said once.
      const once = maps.filter((m, i) => maps.findIndex((o) => o.keys === m.keys && o.label === m.label) === i);
      return once.length ? once : [li(`${leader}l`, 'insertLink')];
    }
    if (pend === `${leader}|`) {
      return (x.leaderMaps ?? [])
        .filter((m) => TABLE_RHS.test(m.rhs))
        .map((m) => ({ keys: leader + m.keys.replace('<lt>', '<'), label: describeRhs(m.rhs), do: rhsAction(m.rhs) }));
    }
    const count = /^(\d+)/.exec(pend)?.[1];
    const rest = pend.replace(/^\d+/, '');
    if (rest === 'g') return VIM_G;
    if (rest === 'z') return VIM_Z;
    if (/^[dcy<>]$/.test(rest)) {
      return [...VIM_OPERATOR, li(rest + rest, 'wholeLine')];
    }
    if (count && !rest) return [li(`${count}j`, 'linesN', { n: count }), li(`${count}w`, 'wordsN', { n: count }), li(`${count}dd`, 'deleteN', { n: count })];
  }

  switch (ctx) {
    case 'normal': {
      const items: LegendItem[] = [
        li('i a o', 'insert', { do: 'vim:i' }),
        li('v V', 'visual', { do: 'vim:v' }),
        li('dd yy p', 'cutCopyPaste'),
        li('u ⌃r', 'undoRedo', { do: 'vim:u', tip: 'undoRedo' }),
        li('/ n', 'search', { do: 'vim:/' }),
        li(`${leader}l`, 'link', { do: 'ex:link' }),
        li('- ' + `${leader}e`, 'explorer', { do: 'ex:explore', tip: 'normalExplorer' }),
      ];
      if (x.source) items.push(li(`${leader}p`, x.split ? 'hidePreview' : 'preview', { do: 'ex:preview split', tip: 'normalPreview' }));
      if (x.split && x.panes) items.push(li('⌃l', 'readPreview', { do: 'app:readPreview', tip: 'readPreview' }));
      else if (x.panes) items.push(PANES_ITEM);
      items.push(
        li(':q', 'close', { do: 'ex:q' }),
        li('gf K', 'followPreviewLink', { do: 'ex:hover', tip: 'normalFollow' }),
        li('⌃w v', 'split', { do: 'ex:vsplit', tip: 'normalSplit' }),
        li('⌘E', 'reading', { do: 'app:reading' }),
        li('ciw', 'changeWord', { do: 'vim:ciw' }),
        li('.', 'repeat', { do: 'vim:.' }),
        li('>> <<', 'indent', { do: 'vim:>>' }),
        li('* #', 'wordSearch', { do: 'vim:*' }),
        li('za', 'fold', { do: 'vim:za', tip: 'fold' }),
        li('gg G', 'topEnd', { do: 'vim:gg' }),
        li('ma \'a', 'marks', { tip: 'marks' }),
        li('"a', 'registers', { tip: 'registers' }),
        li('zz', 'center', { do: 'vim:zz' }),
        li('⌘⇧E', x.source ? 'livePreview' : 'source', { do: 'app:toggleMode' }),
        li(':', 'ex', { do: 'vim::' }),
      );
      if (x.split) items.push(li('⌘⌥P', 'split', { do: 'ex:preview split' }));
      return items;
    }
    case 'insert': {
      const esc = x.escapeSequences?.length ? `Esc ${x.escapeSequences.join(' ')}` : 'Esc';
      return [
        li(esc, 'normal', { do: 'vim:<Esc>' }),
        li('[[', 'linkANote', { do: 'ex:link' }),
        li('⌘K', 'link', { do: 'ex:link' }),
        li('⌘V', 'urlLink'),
        li('⌃w', 'deleteWord'),
        li('⌃u', 'deleteLineStart'),
        li('⌃o', 'oneNormal'),
        li('⌘E', 'reading', { do: 'app:reading' }),
      ];
    }
    case 'visual':
      return [
        li('y d c', 'copyCutChange', { do: 'vim:y' }),
        li('> <', 'indent', { do: 'vim:>' }),
        li('~ u U', 'case', { do: 'vim:~' }),
        li('⌘K', 'makeLink', { do: 'ex:link' }),
        li('Esc', 'normal', { do: 'vim:<Esc>' }),
        li('o', 'otherEnd', { do: 'vim:o' }),
        li('iw ip', 'selectWordPara'),
        li('J', 'join', { do: 'vim:J' }),
        li(':', 'exRange', { do: 'vim::' }),
      ];
    case 'replace':
      return [li('Esc', 'normal', { do: 'vim:<Esc>' })];
    case 'palette':
      return [
        li('↑ ↓ ⌃n ⌃p', 'select'),
        li('⏎', 'run'),
        li('Esc', 'close'),
        li(':', 'commandsOnly'),
        li('Tab', 'next'),
      ];
  }
  return [];
}

/** Vim mode → legend context (`vim-mode-change` payload). */
export function contextForVimMode(mode: string | null | undefined, subMode?: string | null): LegendContext {
  if (mode === 'insert') return 'insert';
  if (mode === 'replace') return 'replace';
  if (mode === 'visual') return 'visual';
  void subMode;
  return 'normal';
}
