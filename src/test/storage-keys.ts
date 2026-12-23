// Every name this app stores under, by what happens to it when a book or an
// account goes. Two checks read it: forget-book.test.ts looks for names in
// the sources, and setup.ts records each key the tests really write.

/** Every `lumi.` / `lumi:` name in the sources. `book`: names a book or its
 *  notes and goes with it (seeded and checked below). `unsent`: goes only
 *  after it was offered. `account`: names no book and goes with the account. `list`: the list of books and accounts itself. */
export const NAMES: Record<string, 'book' | 'unsent' | 'account' | 'list' | 'preference' | 'not a storage key'> = {
  'lumi.activeBook': 'book',
  'lumi.ai.banner.v1': 'book',
  'lumi.conv.ids:': 'book',
  'lumi.conv.seen:': 'book',
  'lumi.home.conversations': 'book',
  'lumi.lastNote.v1:': 'book',
  'lumi.nav.app.v1': 'book',
  'lumi.nav.v1:': 'book',
  'lumi.p2.model:': 'book',
  'lumi.p2.projects:': 'book',
  'lumi.panes.v1:': 'book',
  'lumi.project.last:': 'book',
  'lumi.project.plan': 'book',
  'lumi.recents.v1:': 'book',
  'lumi.refpaths.offered:': 'book',
  'lumi.reminders.fired': 'book',
  'lumi.scroll.v1:': 'book',
  'lumi.v2.bookcounts': 'book',
  'lumi.v2.project.last': 'book',
  'lumi:display:': 'book',
  'lumi.comments.draft:': 'unsent',
  'lumi.comments.pending': 'unsent',
  'lumi.conv.draft:': 'unsent',
  'lumi.conv.pending:': 'unsent',
  'lumi.conv.unowned': 'unsent', // since when that text has no account here
  'lumi.p2.captures:': 'unsent',
  'lumi.p2.pending:': 'unsent',
  'lumi.followed.v1:': 'account', // the sites whose links were followed, and their icons
  'lumi.account.unkept': 'list', // a hash of one not remembered any more; a day at most
  'lumi.account.left': 'list', // written and removed at once, for the other tabs
  'lumi.wipe:': 'list', // an account or book whose wipe did not end: gone once it does
  'lumi.ai.accounts.v1': 'list',
  'lumi.sso.pending': 'list',
  'lumi.sso.used:': 'preference', // the sign-in the person used, offered again after signing out
  'lumi.tab.accounts.v1': 'list',
  'lumi.tab.books.v1': 'list',
  'lumi.v2.session': 'list',
  'lumi.calendar.allBooks': 'preference',
  'lumi.calendar.mode': 'preference',
  'lumi.hints.moved': 'preference',
  'lumi.httpWarningHidden.': 'preference',
  'lumi.issue.props.place': 'preference',
  'lumi.issue.props.rail': 'preference',
  'lumi.note.props.open:': 'preference', // `:note` / `:panel`
  'lumi.note.props.place': 'preference',
  'lumi.onboarding.books.v1': 'preference',
  'lumi.p2.roadmap.zoom': 'preference',
  'lumi.p2.vNotice': 'preference',
  'lumi.panel.dock': 'preference',
  'lumi.panel.props': 'preference',
  'lumi.panel.width': 'preference',
  'lumi.roadmap.zoom': 'preference',
  'lumi.v2.editor': 'preference',
  'lumi.v2.settings': 'preference',
  'lumi.v2.theme': 'preference',
  'lumi.v2.theme-cache': 'preference', // colours of the chosen themes
  'lumi.v2.theme-file.': 'preference', // one theme added from a file, per id
  'lumi.v2.toc-collapsed': 'preference',
  'lumi.v2.zen': 'preference',
  'lumi.window': 'preference',
  'lumi.workspace': 'not a storage key',
  'lumi:comments': 'not a storage key',
  'lumi:conv': 'not a storage key',
  'lumi:daily': 'not a storage key',
  'lumi:init-from-file': 'not a storage key',
  'lumi:op': 'not a storage key',
  'lumi:props': 'not a storage key',
  'lumi:replica-restore': 'not a storage key',
  'lumi:settings': 'not a storage key',
  'lumi:sprint-done': 'not a storage key',
  'lumi:task-recurrence': 'not a storage key',
};

/** A name that ends in `:` or `.` stands for every key it starts. */
const PREFIXES = Object.keys(NAMES).filter((n) => /[:.]$/.test(n));
export const unclassified = (key: string): boolean => !(key in NAMES) && !PREFIXES.some((p) => key.startsWith(p));
