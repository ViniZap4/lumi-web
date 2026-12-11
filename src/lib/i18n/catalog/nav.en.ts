import type { Catalog } from '../core.svelte.ts';
import type { messages } from './nav.ts';

export default {
  history: {
    back: 'Back',
    forward: 'Forward',
    backTitle: 'Back (Ctrl-o)',
    forwardTitle: 'Forward (Ctrl-i)',
    list: 'This pane\'s history',
    start: 'start of history',
    end: 'end of history',
    stale: 'Note removed or no access',
    empty: 'No history in this pane',
  },
  hints: {
    legend: 'hints · Esc cancels',
    status: 'Hint mode: type a label to activate, Esc cancels.',
    notice: 'f is now hints · Ctrl-f scrolls down',
  },
  panel: {
    label: 'Side panel',
    close: 'Close panel',
    flip: 'Switch side',
    openFull: 'Open as a note (Enter)',
    open: 'Open in panel',
    noIssue: 'No issue selected',
    gone: 'The panel\'s issue was removed',
    hint: 'Tab switches focus · Esc closes · Enter opens the note',
  },
  window: {
    new: 'New tab',
    newTitle: 'New window (new browser tab)',
    openNote: 'Open note in new tab',
    blocked: 'The browser blocked the new tab',
  },
  display: {
    list: 'List',
    board: 'Board',
    tree: 'Tree',
    label: 'Display',
    issues: 'Issues',
    roadmap: 'Roadmap',
    status: 'Issues · {display}',
  },
  cmd: {
    back: 'Back in the pane history',
    forward: 'Forward in the pane history',
    hints: 'Hint mode',
    hintsSplit: 'Hint mode (open beside)',
    newWindow: 'New window (new tab)',
    openNoteWindow: 'Open note in new tab',
    panelToggle: 'Open in panel',
    panelLeft: 'Panel on the left',
    panelRight: 'Panel on the right',
    display: 'Cycle issues display',
  },
} satisfies Catalog<typeof messages>;
