<script module lang="ts">
  // main.ts starts it before the mount.
  export { theme } from './lib/theme.svelte.ts';
</script>

<script lang="ts">
  import { onMount, onDestroy, untrack } from 'svelte';
  import { auth } from './lib/auth.svelte.ts';
  import { books } from './lib/books.svelte.ts';
  import { uiState } from './lib/uistate.svelte.ts';
  import { boot } from './lib/session.ts';

  import VaultHomeView from './views/VaultHomeView.svelte';
  import { lazyComponent } from './views/vault/lazy.svelte.ts';
  import { holdForDialog } from './lib/dialog-focus.svelte.ts';
  // Only the book shell is in the boot chunk: sign-in, the books list,
  // settings and the theme picker load when first shown.
  const LoginView = lazyComponent(() => import('./views/LoginView.svelte'));
  const VaultsView = lazyComponent(() => import('./views/VaultsView.svelte'));
  // Início (HOME.md): the launch view; its own chunk (agenda reads,
  // recents, books grid) so the book shell's boot chunk stays lean.
  const HomeView = lazyComponent(() => import('./views/HomeView.svelte'));
  const SettingsView = lazyComponent(() => import('./views/SettingsView.svelte'));
  const ThemePickerModal = lazyComponent(() => import('./components/ThemePickerModal.svelte'));
  // The account switcher (LUMI-363): `Space u` or the account chip.
  const AccountSwitcher = lazyComponent(() => import('./components/AccountSwitcher.svelte'));
  /** A sign-in asked by the switcher finishes the switch. */
  function accountModalDone(): void {
    const key = uiState.afterSignIn;
    uiState.closeAccountModal();
    if (key) void import('./lib/account-switch.ts').then((m) => m.finishSwitch(key));
  }
  // AI confirmations (SPEC-AI §6.3): loaded only once the AI layer wakes
  // (an ai.* feed event, or an account known to hold agent tokens).
  const AIConfirmDialog = lazyComponent(() => import('./components/ai/AIConfirmDialog.svelte'));
  import { aiShell } from './lib/ai-shell.svelte.ts';
  import { accounts } from './lib/accounts.svelte.ts';
  import OfflineRescueBanner from './components/OfflineRescueBanner.svelte';
  import { editorSettings } from './lib/editor-settings.svelte.ts';
  import { setMotionLevel } from './lib/motion.ts';
  import { setLanguage } from './lib/i18n/core.svelte.ts';
  import tAuth from './lib/i18n/catalog/auth.ts';
  import { installAmbient } from './lib/ambient.ts';
  import { installHeldKey } from './lib/held-key.ts';
  import { installReloadOffer } from './lib/reload-offer.ts';
  import { orgLinkCode, parseDeepLink, resolveBook, type DeepLink } from './lib/deeplink.ts';
  import type { Book } from './lib/books-model.ts';
  import { FIXED_SERVER, otherServerLink, SERVER_LOCKED } from './lib/fixed-server.ts';
  import { DEFAULT_SERVER_URL } from './lib/api.ts';
  import tFixed from './lib/i18n/catalog/fixedServer.ts';
  import { navGuarded } from './lib/nav/guard.ts';
  import { initWindowRole, windowParam } from './lib/nav/window.ts';
  import { appRoute, launchesHome } from './lib/home/route.ts';
  import { vaults } from './lib/vaults.svelte.ts';
  import { lazyComponent as lazyHints } from './views/vault/lazy.svelte.ts';
  import type { AppNav } from './lib/nav/app-nav.svelte.ts';
  const HintOverlay = lazyHints(() => import('./components/HintOverlay.svelte'));
  // History + hints of Início, books and settings (SPEC-NAVEGACAO §1, §3):
  // its own lazy chunk, installed once a session exists.
  let appNav = $state.raw<AppNav | null>(null);
  $effect(() => {
    if (!auth.authenticated || appNav) return;
    void import('./lib/nav/app-nav.svelte.ts').then((m) => {
      appNav = m.appNav();
      appNav.install();
    });
  });

  // Settings → Geral → Idioma: applies live (the en catalog loads on demand).
  $effect(() => void setLanguage(editorSettings.value.language));
  // Settings → Reduce motion (on top of prefers-reduced-motion).
  $effect(() => setMotionLevel(editorSettings.value.motion));
  // Settings → reading width + density: one attribute each on <html>;
  // app.css maps them to --md-measure and the row-height tokens.
  $effect(() => {
    const root = document.documentElement;
    root.dataset.measure = editorSettings.value.readingWidth;
    root.dataset.density = editorSettings.value.density;
    // Settings → Divisor: the calm hairline is the default (no attribute).
    if (editorSettings.value.hrStyle === 'gradient') root.dataset.hr = 'gradient';
    else delete root.dataset.hr;
  });

  /** A fixed-server build: a link that names another server opens nothing
   *  and leaves the address (LUMI-365). */
  function refuseOtherServer(): boolean {
    if (!SERVER_LOCKED) return false;
    const clean = otherServerLink(window.location.href);
    if (clean === null) return false;
    window.history.replaceState(window.history.state, '', clean);
    return true;
  }
  function sayOtherServer(): void {
    if (!SERVER_LOCKED) return;
    if (!auth.authenticated) {
      uiState.otherServer = true;
      return;
    }
    uiState.notice = tFixed.otherServer;
    setTimeout(() => (uiState.notice = null), 6000);
  }

  /** An organization's sign-in link: the code leaves the address at once
   *  and waits for the sign-in view (SPEC-ENTERPRISE §22). */
  function takeOrgLink(): boolean {
    const code = orgLinkCode(window.location.hash);
    if (code === null) return false;
    try {
      history.replaceState(history.state, '', location.pathname + location.search);
    } catch {
      /* sandboxed */
    }
    uiState.orgServer = FIXED_SERVER || DEFAULT_SERVER_URL || location.origin;
    uiState.orgCode = code;
    return true;
  }
  function offerOrgLink(): void {
    if (auth.authenticated) void import('./lib/org-link.ts').then((m) => m.offerOrgLink());
  }

  onMount(() => installReloadOffer());
  onMount(() => installHeldKey());

  let offAmbient: (() => void) | null = null;
  onMount(async () => {
    offAmbient = installAmbient();
    // Launch rule (SPEC-PARTE2 §2.1): Início unless the setting says
    // "Última nota aberta" or the URL is a deep link (it wins either way).
    // SSO return (SPEC-ENTERPRISE §9.3): the code rides in the fragment;
    // it is cleared at once and never treated as a deep link. The
    // handoff runs after boot (accounts loaded).
    const ssoHash = /^#sso/.test(window.location.hash) ? window.location.hash : null;
    if (ssoHash) {
      try {
        history.replaceState(history.state, '', location.pathname + location.search);
      } catch {
        /* sandboxed */
      }
    }
    const refused = refuseOtherServer();
    const orgLink = takeOrgLink();
    // Read once: the book shell writes its own address before boot() returns.
    const launchHash = window.location.hash;
    const launchLink = parseDeepLink(launchHash);
    launching = launchLink;
    initWindowRole();
    // A new window (tab) opened on #/home?window=new starts at Início.
    if (launchesHome(editorSettings.value.onLaunch, window.location.hash) || (!launchLink && windowParam(window.location.hash))) books.homeOpen = true;
    try {
      await boot();
    } finally {
      launching = null; // also when it fails: a link waits only for the launch
    }
    if (refused) sayOtherServer();
    if (orgLink) offerOrgLink();
    if (ssoHash) void import('./lib/sso-return.ts').then((m) => m.handleSsoReturn(ssoHash));
    // "Última nota aberta": the active book restores fully (saved layout,
    // last note, scroll), whatever "Ao abrir um livro" says.
    if (!books.homeOpen && !launchLink && books.active) uiState.launchRestore = true;
    aiShell.boot(accounts.list.filter((a) => a.status === 'ok').map((a) => a.key));
    followDeepLink(launchHash);
    window.addEventListener('hashchange', onHashChange);
  });

  onDestroy(() => {
    offAmbient?.();
    window.removeEventListener('hashchange', onHashChange);
  });

  // Deep links (SPEC-PARTE2 §8): #/b/<vault>[/n/<note-id> | /p/<path>].
  // Only books already on this device open; nothing is ever added.
  const bookOf = (link: DeepLink): Book | null => resolveBook(link, books.list, (b) => vaults.list.find((v) => v.id === b.vault_id)?.slug);
  /** The note link the app was opened with, until boot() returns: its note
   *  waits before the book shell can mount, so the shell opens that note and
   *  leaves the address alone. */
  let launching = $state.raw<DeepLink | null>(null);
  $effect.pre(() => {
    const link = launching;
    const book = link && auth.authenticated ? bookOf(link) : null;
    if (link && book) untrack(() => waitForNote(link, book.vault_id));
  });
  function waitForNote(link: DeepLink, vault: string): void {
    if (link.note || link.path) uiState.pendingNote = { vault, note: link.note, path: link.path, view: link.view };
  }

  const onHashChange = (): void => {
    if (!navGuarded()) followDeepLink(window.location.hash);
  };
  function followDeepLink(hash: string): void {
    if (refuseOtherServer()) return sayOtherServer();
    if (takeOrgLink()) return offerOrgLink();
    // SPEC-SETTINGS §7.8: #/settings[/<section | id>] opens the settings screen
    // (the screen resolves the link; an invalid one opens nothing).
    if (/^#\/settings(\/|$)/.test(hash)) {
      if (auth.authenticated) uiState.settings = hash;
      return;
    }
    const link = parseDeepLink(hash);
    if (!link || !auth.authenticated) return;
    const book = bookOf(link);
    if (!book) {
      uiState.notice = tAuth.linkUnknownBook;
      setTimeout(() => (uiState.notice = null), 6000);
      return;
    }
    waitForNote(link, book.vault_id);
    books.setActive(book.id);
  }

  // Routes (SPEC-LIVROS §5):
  //   - no account on this device → LoginView (with the server field)
  //   - selector open, or no active book → books selector (VaultsView)
  //   - otherwise → the active book (VaultHomeView); the active book is
  //     remembered per device and reopened on boot.
  //   - Início (HOME.md) when asked for (launch, `Space g h`) or when no
  //     book is active; the books manager ("Gerenciar livros") on demand.
  let route = $derived(
    appRoute({ authenticated: auth.authenticated, pickerOpen: books.pickerOpen, homeOpen: books.homeOpen, hasActive: books.active != null }),
  );

  // Início has no URL of its own: drop the book/note hash so a reload
  // stays on Início (a deep link typed later still fires hashchange). The
  // last sign-out drops it too: it names a book and a note. A link opened
  // while signed out waits for the sign-in.
  let signedIn = false;
  $effect(() => {
    const left = signedIn && !auth.authenticated;
    signedIn = auth.authenticated;
    if (!left && (route !== 'home' || !books.homeOpen)) return;
    try {
      if (window.location.hash) window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
    } catch {
      /* sandboxed */
    }
  });

  // What a dialog or the settings are asked for with owns the keyboard, also
  // while their chunk loads.
  const over = (v: unknown): unknown => route !== 'login' && v;
  holdForDialog(() => over(uiState.accountModal), LoginView, () => uiState.closeAccountModal());
  holdForDialog(() => over(uiState.accountSwitcher), AccountSwitcher, () => (uiState.accountSwitcher = false));
  holdForDialog(() => over(uiState.settings), SettingsView, () => uiState.closeSettings());
  holdForDialog(() => uiState.themePickerOpen, ThemePickerModal, () => uiState.closeThemePicker());

  function onAccountModalKey(e: KeyboardEvent): void {
    if (e.key === 'Escape') uiState.closeAccountModal();
  }
</script>

{#if auth.initialising || (route === 'login' && !LoginView.current) || (route === 'vaults' && !VaultsView.current) || (route === 'home' && !HomeView.current)}
  <div class="boot"><span class="ui-wordmark"><span class="mark"></span>lumi</span></div>
{:else if route === 'login' && LoginView.current}
  <LoginView.current />
{:else if route === 'vaults' && VaultsView.current}
  <VaultsView.current />
{:else if route === 'home' && HomeView.current}
  <HomeView.current />
{:else}
  <VaultHomeView />
{/if}

{#if uiState.accountModal && route !== 'login' && LoginView.current}
  <div class="modal-overlay" role="presentation" onmousedown={(e) => { if (e.target === e.currentTarget) e.preventDefault(); }} onclick={() => uiState.closeAccountModal()} onkeydown={onAccountModalKey}>
    <div
      class="modal-panel"
      role="dialog"
      aria-modal="true"
      aria-label={uiState.accountModal.username ? tAuth.login.signInTitle : tAuth.login.addServer}
      tabindex="-1"
      onclick={(e) => e.stopPropagation()}
      onkeydown={(e) => { if (e.key === 'Escape') uiState.closeAccountModal(); e.stopPropagation(); }}
    >
      <LoginView.current
        embedded
        presetServer={uiState.accountModal.server}
        presetUsername={uiState.accountModal.username}
        ondone={accountModalDone}
        oncancel={() => uiState.closeAccountModal()}
      />
    </div>
  </div>
{/if}

{#if uiState.accountSwitcher && route !== 'login' && AccountSwitcher.current}
  <AccountSwitcher.current />
{/if}

{#if uiState.settings && route !== 'login' && SettingsView.current}
  <SettingsView.current />
{/if}

{#if appNav?.hints && HintOverlay.current}
  <!-- f / F over the books overview and settings (SPEC-NAVEGACAO §3).
       Settings: the top bar stays usable, what they cover is inert. -->
  <HintOverlay.current
    root={() => (uiState.settings ? document.body : document.querySelector<HTMLElement>('.vaults-view, .home-view') ?? document.body)}
    split={appNav.hints.split}
    onclose={() => { if (appNav) appNav.hints = null; }}
  />
{/if}

{#if appNav?.notice}
  <div class="app-notice" role="status">{appNav.notice}</div>
{/if}

{#if aiShell.awake && auth.authenticated && AIConfirmDialog.current}
  <AIConfirmDialog.current />
{/if}

{#if uiState.themePickerOpen && ThemePickerModal.current}
  <ThemePickerModal.current />
{/if}

<OfflineRescueBanner />

{#if uiState.notice}
  <div class="app-notice" role="status">{uiState.notice}</div>
{/if}

<style>
  :global(body) {
    margin: 0;
    background: var(--color-background);
  }

  .modal-overlay {
    position: fixed;
    inset: 0;
    background: color-mix(in srgb, var(--color-overlay-bg) 55%, rgba(0, 0, 0, 0.45));
    backdrop-filter: blur(2px);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: var(--sp-4);
    z-index: 200;
  }
  .modal-panel {
    background: var(--color-background);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-pop);
    width: min(420px, 100%);
    max-height: 92vh;
    overflow: auto;
    outline: none;
  }

  .app-notice {
    position: fixed;
    left: 50%;
    bottom: calc(var(--bar-h) + var(--sp-4));
    transform: translateX(-50%);
    z-index: 400;
    max-width: min(520px, calc(100vw - 32px));
    padding: var(--sp-2) var(--sp-4);
    border: 1px solid var(--hairline);
    border-radius: var(--radius);
    background: var(--color-background);
    box-shadow: var(--shadow-pop);
    font-size: var(--text-sm);
    animation: ui-rise 160ms var(--ease);
  }

  .boot {
    min-height: 100vh;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--color-background);
    color: var(--color-text-dim, var(--color-muted));
  }
</style>
