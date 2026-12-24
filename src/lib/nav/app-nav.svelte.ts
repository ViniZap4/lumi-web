// Back / forward history and hint mode for the app-level screens that
// fill the window and have no pane: Início, the books overview and the
// settings screen (SPEC-NAVEGACAO §1.1, §3.1; contexts `home`,
// `books.overview`, `settings`). One history per tab, session only
// (sessionStorage: a reload survives, closing the tab drops it; sign-out
// drops it at once, LGPD). Inside a book the panes own their histories
// (views/vault/nav.svelte.ts) and this controller stays out of the way.
// Lazy: loaded after sign-in, never in the shell chunk.

import { untrack } from 'svelte';
import { auth } from '../auth.svelte.ts';
import { books } from '../books.svelte.ts';
import { uiState } from '../uistate.svelte.ts';
import { isEditableTarget } from '../shortcuts.ts';
import { appRoute } from '../home/route.ts';
import { NavHistory, type NavEntry } from './history.ts';
import { NavKeymap, type NavContext } from './nav-keys.ts';
import { APP_NAV_KEY, ListedBooks, pruneStored, type GoneBooks } from './listed.ts';
import { navGuard } from './guard.ts';
import { bookShell } from '../settings/shell.ts';
import { pressesWithSpace } from '../settings/settings-keymap.ts';
import { newWindowUrl, openWindow } from './window.ts';
import { toasts } from '../toasts.svelte.ts';
import tn from '../i18n/catalog/nav.ts';
import ta from '../i18n/catalog/navapp.ts';

export interface AppNavData {
  kind: 'home' | 'books' | 'settings' | 'book';
  /** Book id (`book`) or the settings link (`settings`). */
  ref?: string;
}
export type AppEntry = NavEntry<AppNavData>;

export { APP_NAV_KEY };
const NOTICE_MS = 1200;

/** The entry for what the window shows, or null while signed out. */
export function appEntryFor(s: {
  authenticated: boolean;
  pickerOpen: boolean;
  homeOpen: boolean;
  activeBook: { id: string; name: string } | null;
  settings: string | null;
}): AppEntry | null {
  if (!s.authenticated) return null;
  if (s.settings) return { key: 'settings', title: ta.title.settings, data: { kind: 'settings', ref: s.settings } };
  const r = appRoute({ authenticated: true, pickerOpen: s.pickerOpen, homeOpen: s.homeOpen, hasActive: s.activeBook != null });
  if (r === 'home') return { key: 'home', title: ta.title.home, data: { kind: 'home' } };
  if (r === 'vaults') return { key: 'books', title: ta.title.books, data: { kind: 'books' } };
  if (r === 'vault' && s.activeBook) return { key: 'book:' + s.activeBook.id, title: s.activeBook.name || ta.title.book, data: { kind: 'book', ref: s.activeBook.id } };
  return null;
}

export class AppNav {
  hist: NavHistory<AppNavData> = load() ?? new NavHistory<AppNavData>();
  version = $state(0);
  /** "início do histórico" / "fim do histórico". */
  notice = $state<string | null>(null);
  /** Hint mode over the books overview / settings (the overlay lives in App). */
  hints = $state<{ split: boolean } | null>(null);

  private readonly keys = new NavKeymap();
  private dispose: (() => void) | null = null;
  private off: (() => void) | null = null;
  private noticeTimer: ReturnType<typeof setTimeout> | null = null;
  private restoring: string | null = null;

  install(): void {
    if (this.dispose) return;
    // A history kept from before: only of books still listed.
    if (books.complete) this.hist.prune((e) => !this.stale(e));
    const listed = new ListedBooks();
    this.dispose = $effect.root(() => {
      $effect(() => {
        const gone = listed.update();
        if (gone) untrack(() => this.prune(gone));
      });
      $effect(() => {
        const e = appEntryFor({
          authenticated: auth.authenticated,
          pickerOpen: books.pickerOpen,
          homeOpen: books.homeOpen,
          activeBook: books.active ? { id: books.active.id, name: books.active.name } : null,
          settings: uiState.settings,
        });
        // Both write `version` and read it to add one: untracked, or it loops.
        untrack(() => (e ? this.record(e) : this.drop()));
      });
    });
    const onKey = (e: KeyboardEvent) => this.onKey(e);
    window.addEventListener('keydown', onKey, true);
    const onMouse = (e: MouseEvent) => {
      if ((e.button !== 3 && e.button !== 4) || this.context() == null) return;
      e.preventDefault();
      // One press, one move: the pane under the settings hears it too.
      e.stopImmediatePropagation();
      if (e.type === 'mouseup') this.move(e.button === 3 ? -1 : 1);
    };
    window.addEventListener('mouseup', onMouse, true);
    window.addEventListener('auxclick', onMouse, true);
    this.off = () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('mouseup', onMouse, true);
      window.removeEventListener('auxclick', onMouse, true);
    };
  }

  destroy(): void {
    this.dispose?.();
    this.dispose = null;
    this.off?.();
    this.off = null;
    if (this.noticeTimer) clearTimeout(this.noticeTimer);
  }

  // ---- recording ----------------------------------------------------------

  private record(e: AppEntry): void {
    if (this.restoring) {
      if (this.restoring === e.key) this.restoring = null;
      else return;
    }
    this.hist.push(e);
    save(this.hist);
    this.version++;
  }

  /** Books gone from the list (one account of several signed out, say):
   *  their names leave this history, their notes the kept pane histories,
   *  also with no book on screen. */
  private prune(gone: GoneBooks): void {
    const alive = (e: AppEntry): boolean => !(e.data?.kind === 'book' && gone.books.has(e.data.ref!));
    this.hist.prune(alive);
    if (this.restoring !== this.hist.current?.key) this.restoring = null;
    if (this.hist.length) save(this.hist);
    else forgetStored();
    pruneStored((v) => gone.vaults.has(v));
    this.version++;
  }

  /** Signed out: nothing of the account stays. */
  drop(): void {
    if (!this.hist.length) return;
    this.hist = new NavHistory<AppNavData>();
    forgetStored();
    this.version++;
  }

  // ---- moving -------------------------------------------------------------

  get canBack(): boolean {
    void this.version;
    return this.hist.canBack;
  }
  get canForward(): boolean {
    void this.version;
    return this.hist.canForward;
  }

  private stale = (e: AppEntry): boolean => e.data?.kind === 'book' && !books.list.some((b) => b.id === e.data?.ref);

  move(dir: 1 | -1): boolean {
    // Leaving the settings asks first about edits not saved.
    if (uiState.settings && (dir < 0 ? this.hist.canBack : this.hist.canForward) && bookShell.asks?.(() => void this.move(dir))) return false;
    const r = dir < 0 ? this.hist.back(this.stale) : this.hist.forward(this.stale);
    if (!r.moved) {
      if (r.edge) this.edge(r.edge);
      return false;
    }
    this.show(r.entry);
    save(this.hist);
    this.version++;
    return true;
  }

  private show(e: AppEntry): void {
    const d = e.data;
    if (!d) return;
    navGuard.until = performance.now() + 400;
    this.restoring = e.key;
    uiState.settings = null;
    switch (d.kind) {
      case 'home':
        books.openHome();
        break;
      case 'books':
        books.openPicker();
        break;
      case 'settings':
        // The screen opens over whatever is behind it.
        uiState.settings = d.ref ?? 'general';
        break;
      case 'book':
        if (d.ref) books.setActive(d.ref);
        break;
    }
  }

  private edge(which: 'start' | 'end'): void {
    this.notice = which === 'start' ? tn.history.start : tn.history.end;
    if (this.noticeTimer) clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => (this.notice = null), NOTICE_MS);
  }

  // ---- keys ---------------------------------------------------------------

  /** The nav context of what fills the window, or null inside a book. */
  context(): NavContext | null {
    if (!auth.authenticated) return null;
    if (uiState.settings) return 'settings';
    const r = appRoute({ authenticated: true, pickerOpen: books.pickerOpen, homeOpen: books.homeOpen, hasActive: books.active != null });
    return r === 'home' ? 'home' : r === 'vaults' ? 'books.overview' : null;
  }

  private blocked(): boolean {
    return !!(uiState.accountModal || uiState.accountSwitcher || uiState.createBookOpen || uiState.helpOpen || uiState.themePickerOpen || this.hints);
  }

  private onKey(e: KeyboardEvent): void {
    const ctx = this.context();
    if (!ctx || this.blocked()) return;
    // Settings may sit over a book: only its own layer counts.
    const editable = isEditableTarget(e.target) || !!(e.target as HTMLElement | null)?.closest?.('.cm-editor');
    if (editable && !(e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'h')) {
      this.keys.reset();
      return;
    }
    const modified = e.ctrlKey || e.metaKey || e.altKey;
    const armed = this.keys.pending != null;
    // Início keeps its own plain keys (f / F, Space → palette); here only
    // the modified keys and the chords after Ctrl-w are read.
    if (ctx === 'home' && !modified && !armed) return;
    if (ctx === 'home' && e.key === ' ') return;
    if (ctx === 'settings' && e.key === ' ' && !armed && pressesWithSpace(e.target)) return;
    // The list of books: Space on a button presses it, as Enter does.
    if (ctx === 'books.overview' && e.key === ' ' && !armed && (e.target as HTMLElement | null)?.closest?.('button, a[href], summary, [role="button"]')) return;
    const r = this.keys.feed(e, ctx);
    if (!r) return;
    if (r.command === 'pending') {
      // Ctrl-w is the browser's close-tab: never swallow it.
      if (this.keys.pending === 'Space') e.preventDefault();
      return;
    }
    if (ctx === 'home' && r.command === 'hints.start' && !modified) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    this.keys.reset();
    switch (r.command) {
      case 'nav.back':
        this.move(-1);
        break;
      case 'nav.forward':
        this.move(1);
        break;
      case 'hints.start':
        this.hints = { split: !!(r.args as { split?: boolean } | undefined)?.split };
        break;
      case 'window.new':
        this.newWindow();
        break;
    }
  }

  newWindow(): void {
    if (!openWindow(newWindowUrl())) toasts.push(ta.windowBlocked, 'warn');
  }
}

function load(): NavHistory<AppNavData> | null {
  try {
    return NavHistory.from<AppNavData>(JSON.parse(sessionStorage.getItem(APP_NAV_KEY) ?? 'null'));
  } catch {
    return null;
  }
}
function forgetStored(): void {
  try {
    sessionStorage.removeItem(APP_NAV_KEY);
  } catch {
    /* storage unavailable */
  }
}
function save(h: NavHistory<AppNavData>): void {
  try {
    sessionStorage.setItem(APP_NAV_KEY, JSON.stringify(h));
  } catch {
    /* storage unavailable */
  }
}

let shared: AppNav | null = null;
/** The one controller of this tab (created on first use). */
export function appNav(): AppNav {
  return (shared ??= new AppNav());
}
