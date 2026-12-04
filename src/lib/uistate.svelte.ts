// Cross-cutting UI state that doesn't fit neatly into any domain
// store: the theme picker, and the account modal used for
// "Adicionar servidor…" and for re-entering an account that
// "Precisa entrar" (SPEC-LIVROS §5).

export interface AccountModalState {
  server: string | null;
  username: string | null;
}

export type SettingsSection = 'general' | 'editor' | 'vim' | 'appearance' | 'keys' | 'storage' | 'account' | 'ai';

class UIState {
  themePickerOpen = $state(false);
  /** Full-screen settings view (null = closed). */
  settings = $state<SettingsSection | null>(null);
  /** `?` keymap overlay. */
  helpOpen = $state(false);

  openSettings(section: SettingsSection = 'editor'): void {
    this.settings = section;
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
  createBookOpen = $state(false);

  openThemePicker(): void {
    this.themePickerOpen = true;
  }

  closeThemePicker(): void {
    this.themePickerOpen = false;
  }

  toggleThemePicker(): void {
    this.themePickerOpen = !this.themePickerOpen;
  }

  openAddServer(): void {
    this.accountModal = { server: null, username: null };
  }

  openSignIn(server: string, username: string): void {
    this.accountModal = { server, username };
  }

  closeAccountModal(): void {
    this.accountModal = null;
  }
}

export const uiState = new UIState();
