// Cross-cutting UI state that doesn't fit neatly into any domain
// store: the theme picker, and the account modal used for
// "Adicionar servidor…" and for re-entering an account that
// "Precisa entrar" (SPEC-LIVROS §5).

import { vaults } from './vaults.svelte.ts';

export interface AccountModalState {
  server: string | null;
  username: string | null;
}

/** What the settings screen opens on: a section id (`appearance`), a row
 *  id or unique suffix (`editor.vim`), an old section name (`vim`, `keys`,
 *  `storage`, `account`), or a whole link (`#/settings/ia`, `:settings ia`);
 *  the screen resolves it with SPEC-SETTINGS §7.8. Two more are the app's
 *  own: `landing` (the open book, else the first section) and
 *  `book[:tab][@vault]` (a book's page: the open one, or `vault`'s). */
export type SettingsSection = string;

class UIState {
  themePickerOpen = $state(false);
  /** Full-screen settings view (null = closed). */
  settings = $state<SettingsSection | null>(null);
  /** `?` keymap overlay. */
  helpOpen = $state(false);

  openSettings(section: SettingsSection = 'general'): void {
    this.settings = section || 'general';
  }

  /** The open book's page (`Space b`, SPEC-KEYMAP §4.16) on `tab`, or on
   *  the tab used there last. `vault`: the focused pane's book when it is
   *  not the open one (a cross-book pane). */
  openBookSettings(tab?: string, vault: string | null = null): void {
    const other = vault && vault !== vaults.selectedID ? `@${vault}` : '';
    this.settings = (tab ? `book:${tab}` : 'book') + other;
  }

  /** `:settings [arg]` typed in any command line. */
  openSettingsArg(arg: string): void {
    this.settings = arg.trim() ? ':settings ' + arg.trim() : 'landing';
  }

  closeSettings(): void {
    this.settings = null;
  }

  /** A deep link (`#/b/<vault>/n/<note>`) waiting for its book's notes
   *  to load; VaultHomeView opens the note and clears it. `split`
   *  (Início `o`): beside the book's own opening note, in a split. */
  pendingNote = $state<{
    vault: string;
    note?: string;
    path?: string;
    split?: boolean;
    view?: string;
    /** Open book `vault` as it would open, with this note of ANOTHER
     *  book in a cross-book pane beside it (SPEC-PARTE2 §3.1). */
    beside?: { vault: string; note: string };
  } | null>(null);
  /** Início asked a book for its Agenda, Calendário or today's daily
   *  note (HOME.md); the book shell runs it once its notes are in. */
  pendingDates = $state<{ vault: string; what: 'agenda' | 'calendar' | 'today' | 'new' } | null>(null);
  /** Launch with "Ao abrir o lumi: Última nota aberta": the first book
   *  opened restores its last note in the same state, whatever "Ao abrir
   *  um livro" says. Consumed by the book shell. */
  launchRestore = $state(false);
  /** Short app-level notice (e.g. a deep link to an unknown book). */
  notice = $state<string | null>(null);

  accountModal = $state<AccountModalState | null>(null);
  /** An account key to switch to once its sign-in is done (LUMI-363). */
  afterSignIn: string | null = null;
  /** The account switcher (`Space u`, the account chip). */
  accountSwitcher = $state(false);
  /** "Sair…" in the settings: the books list opens with the focus on that
   *  account's sign-out button. */
  signOutHere = $state(false);
  createBookOpen = $state(false);
  /** A link named another server, in a fixed-server build (LUMI-365): the
   *  login says so. */
  otherServer = $state(false);
  /** The code of an organization's sign-in link (`#/entrar/<code>`), until
   *  the sign-in view sends it. Never stored. */
  orgCode = $state<string | null>(null);
  /** The server this app started with when the link was followed: the code
   *  is for that one, and no other is given it. */
  orgServer = $state<string | null>(null);

  openThemePicker(): void {
    this.themePickerOpen = true;
  }

  closeThemePicker(): void {
    this.themePickerOpen = false;
  }

  toggleThemePicker(): void {
    this.themePickerOpen = !this.themePickerOpen;
  }

  /** The ONE way to add an account or a server: every entry point calls it. */
  openAddServer(): void {
    this.afterSignIn = null;
    this.accountModal = { server: null, username: null };
  }

  /** `then`: the account the app switches to when the sign-in succeeds. */
  openSignIn(server: string, username: string, then: string | null = null): void {
    this.afterSignIn = then;
    this.accountModal = { server, username };
  }

  closeAccountModal(): void {
    this.afterSignIn = null;
    this.accountModal = null;
  }
}

export const uiState = new UIState();
