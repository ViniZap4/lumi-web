<script lang="ts" module>
  /** The tab used last in each book, for this session. */
  const lastTab = new Map<string, string>();
</script>

<script lang="ts">
  // The open book's page of the settings screen (SPEC-SETTINGS §2.1): who
  // you are in it, the tab strip and the tabs. State and actions live in
  // vault-settings/settings.svelte.ts; each tab is a component. The stores
  // behind the tabs hold one book, the active one. The screen
  // (views/SettingsView.svelte) owns the keyboard and drives this page
  // through its exported functions.
  //
  // Capability gating: affordances the current user cannot use are
  // hidden. The server is the source of truth either way (it rejects
  // without the capability), so this is purely UX.
  import { onMount, tick, untrack } from 'svelte';
  import { captureFocus, focusables, trapTab } from '../../lib/list-keys.ts';
  import { auth } from '../../lib/auth.svelte.ts';
  import { books } from '../../lib/books.svelte.ts';
  import { serverLabel } from '../../lib/serverurl.ts';
  import { vaults } from '../../lib/vaults.svelte.ts';
  import { vaultMembers } from '../../lib/vaultmembers.svelte.ts';
  import { federation } from '../../lib/federation.svelte.ts';
  import { VaultSettingsController, type Held } from './settings.svelte.ts';
  import PeopleTab from './PeopleTab.svelte';
  import RolesTab from './RolesTab.svelte';
  import SharingTab from './SharingTab.svelte';
  import { lazyComponent } from '../../views/vault/lazy.svelte.ts';
  import { onlyReloadHelps, reloadSafely } from '../../lib/reload-offer.ts';
  // Federação loads when opened: the largest tab, and few books have it.
  const FederationTab = lazyComponent(() => import('./FederationTab.svelte'));
  // The IA tab loads when opened (SPEC-AI §11).
  const AITab = lazyComponent(() => import('./AITab.svelte'));
  // Calendário (SPEC-DATES §5, §6) loads when opened.
  const CalendarTab = lazyComponent(() => import('./CalendarTab.svelte'));
  // Pastas (SPEC-TEMPLATES §3: templates folder, folder rules) loads when opened.
  const FoldersTab = lazyComponent(() => import('./FoldersTab.svelte'));
  // Tarefas: the book's task statuses (SPEC-PROJECTS §2.1), lazy too.
  const TasksTab = lazyComponent(() => import('./TasksTab.svelte'));
  // Projetos: "Converter referências em caminhos" (SPEC-PROJECTS-V2 §3.4), lazy.
  const ProjectsTab = lazyComponent(() => import('./ProjectsTab.svelte'));
  // Integrações: webhooks and the event log (SPEC-EVENTS §11), lazy;
  // shown only to holders of webhook.manage.
  const IntegrationsTab = lazyComponent(() => import('./IntegrationsTab.svelte'));
  /** The tabs that are a chunk of their own. */
  const LAZY: Partial<Record<Tab, { readonly ready: boolean; preload(): Promise<unknown> }>> = {
    federation: FederationTab, ai: AITab, calendar: CalendarTab, folders: FoldersTab, tasks: TasksTab, projects: ProjectsTab, integrations: IntegrationsTab,
  };
  import { nearestTo } from './focus.ts';
  import SettingsConfirms from './SettingsConfirms.svelte';
  import tb from '../../lib/i18n/catalog/bookSettings.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';

  type Tab = 'people' | 'roles' | 'sharing' | 'federation' | 'ai' | 'calendar' | 'folders' | 'tasks' | 'projects' | 'integrations';
  interface Props {
    /** The tab asked for; a new object asks again. Without one, the tab used last. */
    request?: { tab: string | null };
    /** Take the keyboard when it opens. */
    autofocus?: boolean;
    /** Asked before the tab changes; true: not now, `go` runs on a yes. */
    onleavetab?: (go: () => void) => boolean;
  }
  const { request = { tab: null }, autofocus = false, onleavetab }: Props = $props();

  const BASE_TABS: Tab[] = ['people', 'roles', 'sharing', 'federation', 'ai', 'calendar', 'folders', 'tasks', 'projects'];
  const ALL_TABS: Tab[] = [...BASE_TABS, 'integrations'];
  /** Tabs made of the members, roles and links of the book. */
  const NEEDS_MEMBERS: Tab[] = ['people', 'roles', 'sharing', 'federation'];
  const known = (t: string | null | undefined): Tab | null => (ALL_TABS.includes(t as Tab) ? (t as Tab) : null);
  const vid = untrack(() => vaults.selectedID ?? '');
  let tab = $state<Tab>(untrack(() => known(request.tab) ?? known(lastTab.get(vid)) ?? 'people'));
  $effect(() => {
    const t = known(request.tab);
    if (t) tab = t;
  });
  $effect(() => void lastTab.set(vid, tab));

  const s = new VaultSettingsController();
  s.install();
  // Integrações joins last (no digit shifts for the others) once the
  // members load says the caller holds webhook.manage.
  const TABS = $derived<Tab[]>(s.canManageWebhooks || tab === 'integrations' ? ALL_TABS : BASE_TABS);

  const plain = (label: string): string => label.replace(/\s*\(\{n\}\)/, '');
  const fedReady = $derived(federation.loadedVaultID != null && federation.loadedVaultID === vaults.selectedID);
  const tabLabel = (t: Tab): string => {
    const L = tb.modal.tabs;
    switch (t) {
      case 'people': return s.ready ? fmt(L.people, { n: vaultMembers.members.length }) : plain(L.people);
      case 'roles': return s.ready ? fmt(L.roles, { n: vaultMembers.roles.length }) : plain(L.roles);
      case 'sharing': return L.sharing;
      case 'federation': return fedReady && federation.federations.length ? fmt(L.federation, { n: federation.federations.length }) : plain(L.federation);
      case 'ai': return L.ai;
      case 'calendar': return L.calendar;
      case 'folders': return L.folders;
      case 'tasks': return L.tasks;
      case 'projects': return L.projects;
      case 'integrations': return L.integrations;
    }
  };

  // ---- who you are in this book --------------------------------------------
  const book = $derived(books.active);
  const mine = $derived(s.ready ? vaultMembers.members.find((m) => m.user_id === auth.user?.id) : undefined);
  const role = $derived(mine?.role_name ?? books.info[vid]?.role ?? '');
  const seesOnly = $derived(!!mine && !s.canManageVault && !s.canManageMembers && !s.canManageRoles);
  const who = $derived(
    book ? fmt(!role ? tb.page.asNoRole : s.ready && s.canManageVault ? tb.page.manages : tb.page.as, { role, user: book.account, server: serverLabel(book.server_url) }) : '',
  );

  let root = $state<HTMLElement | null>(null);
  let integrations = $state<{ onkey(e: KeyboardEvent): void } | null>(null);
  // Also when something else moved the shared stores to another book.
  $effect(() => {
    if (vaultMembers.vaultID !== vid) untrack(() => void vaultMembers.openVault(vid || null));
    if (federation.vaultID !== vid) untrack(() => void federation.openVault(vid || null));
  });
  onMount(() => {
    void vaultMembers.openVault(vid || null);
    void federation.openVault(vid || null);
    if (autofocus) void tick().then(focusTab);
    // An action that removes the control it ran from (a member, an invite)
    // would leave the keyboard nowhere: it goes to what is beside it, else
    // back to the tab, and the page never scrolls for it.
    const gone = new MutationObserver(() => {
      enterNow();
      if (hadFocus && document.activeElement === document.body) ((opener?.isConnected ? opener : null) ?? nearestTo(near, nearRow, panel()) ?? tabEl())?.focus({ preventScroll: true });
    });
    if (root) gone.observe(root, { childList: true, subtree: true });
    return () => gone.disconnect();
    // The stores are not cleared: other consumers may still render off them.
  });
  let hadFocus = false;
  // What held the focus last, and which row it was in.
  let near: HTMLElement[] = [];
  let nearRow = 0;
  /** What opened the form that has the focus: closing it goes back there. */
  let opener: HTMLElement | null = null;
  function remember(e: FocusEvent): void {
    hadFocus = true;
    const form = (e.target as HTMLElement).closest('form');
    if (!form) opener = null;
    else if (!near.includes(form)) opener = near[0] ?? null;
    near = [];
    for (let el = e.target as HTMLElement | null; el && el !== root; el = el.parentElement) near.push(el);
    const row = (e.target as HTMLElement).closest('li.row');
    nearRow = row ? [...(row.parentElement?.children ?? [])].indexOf(row) : 0;
  }

  // ---- confirms ---------------------------------------------------------------
  const confirming = $derived(!!(s.pendingDeleteRole || s.pendingTransfer || s.pendingRevokeFederation || s.pendingRemoveFedMember));
  $effect(() => {
    if (!confirming) return;
    const restore = captureFocus();
    // The way out has the focus, never the destructive button.
    void tick().then(() => root?.querySelector<HTMLElement>('.overlay.nested .link')?.focus());
    return () => {
      restore();
      if (!root?.contains(document.activeElement)) focusTab();
    };
  });

  // ---- what the screen's keys do here -------------------------------------
  const panel = (): HTMLElement | null => root?.querySelector<HTMLElement>('[role="tabpanel"]') ?? null;
  const rows = (): HTMLElement[] => [...(panel()?.querySelectorAll<HTMLElement>('li.row') ?? [])];
  const active = (): HTMLElement | null => document.activeElement as HTMLElement | null;

  export function focusTab(): void {
    tabEl()?.focus();
  }
  const tabEl = (): HTMLElement | null => root?.querySelector<HTMLElement>(`#vs-tab-${tab}`) ?? null;
  /** `1`-`9`: the visible tab with that number; past the last, nothing. */
  export function goTab(n: number): void {
    const t = TABS[n - 1];
    if (t) select(t);
  }
  /** `[` / `]`: previous / next tab, wrapping. */
  export function stepTab(d: 1 | -1): void {
    select(TABS[(TABS.indexOf(tab) + d + TABS.length) % TABS.length]!);
  }
  function select(t: Tab): void {
    if (t !== tab && onleavetab?.(() => select(t))) return;
    enterWhenReady = false;
    tab = t;
    void tick().then(focusTab);
  }
  // ---- a tab that is still on its way ---------------------------------------
  /** The tab whose chunk did not come. */
  let missing = $state<Tab | null>(null);
  let failures = 0;
  let reloadOnly = $state(false);
  /** `l` was pressed before the tab, or what it loads, was there. */
  let enterWhenReady = false;
  function enterNow(): void {
    const p = panel();
    if (!enterWhenReady || !p || p.dataset.loading != null) return;
    // Only if the keyboard is still where the key was pressed.
    if (active() !== tabEl()) enterWhenReady = false;
    else if (rows().length || focusables(p).length) {
      enterWhenReady = false;
      enter();
    }
  }
  function fetchTab(t: Tab): void {
    missing = null;
    LAZY[t]?.preload().then(
      () => (failures = 0),
      () => {
        if (t !== tab) return; // left meanwhile
        reloadOnly = onlyReloadHelps(++failures);
        missing = t;
      },
    );
  }
  $effect(() => {
    const t = tab;
    if (LAZY[t] && !LAZY[t].ready) untrack(() => fetchTab(t));
  });
  // Narrow, the strip scrolls sideways: the open tab is always in it.
  $effect(() => {
    root?.querySelector<HTMLElement>(`#vs-tab-${tab}`)?.scrollIntoView?.({ block: 'nearest', inline: 'center' });
  });
  /** `j` / `k` / `gg` / `G`: the rows of the tab; one without rows scrolls. */
  export function move(n: number): void {
    const list = rows();
    if (!list.length) return void root?.scrollBy?.({ top: Number.isFinite(n) ? n * 60 : n > 0 ? root.scrollHeight : -root.scrollHeight });
    const at = list.findIndex((r) => r.contains(active()));
    const to = at < 0 && Number.isFinite(n) ? (n > 0 ? 0 : list.length - 1) : Math.max(0, Math.min(list.length - 1, at + n));
    list[to]!.focus();
  }
  /** `l` / Enter: from the tab into its rows or first control, from a row
   *  into its first control, on a control press it. */
  export function enter(): void {
    const el = active();
    const p = panel();
    if (!el || !p) return;
    if (el.matches('li.row')) focusables(el)[0]?.focus();
    else if (p.contains(el)) el.click();
    else if (p.dataset.loading != null) enterWhenReady = true;
    else (rows()[0] ?? focusables(p)[0])?.focus();
  }
  /** Esc in a field: out of it, onto its row or the tab. */
  export function leaveField(): void {
    const row = active()?.closest<HTMLElement>('li.row');
    if (row) row.focus();
    else focusTab();
  }
  /** Esc: closes a confirm or an inline form; false when none is open. */
  export function dismiss(): boolean {
    if (!s.dismiss()) return false;
    void tick().then(() => !root?.contains(active()) && focusTab());
    return true;
  }
  /** A key pressed outside the tab's own panel, offered to the tab. True
   *  when it took it. */
  export function tabKey(e: KeyboardEvent): boolean {
    if (tab === 'integrations' && !panel()?.contains(e.target as Node)) integrations?.onkey(e);
    return e.defaultPrevented;
  }
  /** What leaving this book would lose, or only going to its tab `to`
   *  (null: the tab it is on). */
  export const held = (to?: string | null): Held | null => (to === undefined ? s.held() : to === null || to === tab ? null : s.heldByTab());
  /** A confirm is open: it has the keyboard. True when it took the key. */
  export function confirmKey(e: KeyboardEvent): boolean {
    if (!confirming) return false;
    if (e.key === 'Escape') {
      e.preventDefault();
      dismiss();
    } else trapTab(e, root?.querySelector<HTMLElement>('.overlay.nested .panel') ?? null);
    return true;
  }
</script>

<div
  class="book-page"
  bind:this={root}
  data-book-page
  data-testid="vault-settings"
  role="group"
  aria-labelledby="vs-title"
  onfocusin={remember}
  onfocusout={(e) => { if (e.relatedTarget) hadFocus = root?.contains(e.relatedTarget as Node) ?? false; }}
>
  <div class="in" class:wide={tab === 'tasks'}>
    <header class="head">
      <h2 id="vs-title">{vaults.selected?.name ?? book?.name ?? tb.modal.fallbackTitle}</h2>
      <p class="who">{who} {#if seesOnly}{tb.page.seesOnly}{/if}</p>
    </header>

    <div class="tabs" role="tablist" aria-label={tb.modal.tabsLabel}>
      {#each TABS as t (t)}
        <button
          type="button"
          class="tab"
          class:active={tab === t}
          role="tab"
          id="vs-tab-{t}"
          aria-controls="vs-panel-{t}"
          aria-selected={tab === t}
          tabindex={tab === t ? 0 : -1}
          onclick={() => select(t)}
        >{tabLabel(t)}</button>
      {/each}
    </div>

    {#if !s.ready && vaultMembers.loading}
      <div class="placeholder">{tb.modal.loading}</div>
    {:else if vaultMembers.lastError}
      {#if s.ready}
        <div class="error" role="alert">{vaultMembers.lastError}</div>
      {:else if NEEDS_MEMBERS.includes(tab)}
        <div class="failed" role="alert" data-testid="people-failed">
          <span title={vaultMembers.lastError}>{tb.modal.loadFailed}</span>
          <button type="button" class="ui-btn sm" onclick={() => void vaultMembers.openVault(vid || null)}>{tb.modal.retry}</button>
        </div>
      {/if}
    {/if}

    {#if !s.ready && NEEDS_MEMBERS.includes(tab)}
      <!-- Not this book's people and roles yet, or refused: nothing to act on. -->
      <div class="body" role="tabpanel" id="vs-panel-{tab}" aria-labelledby="vs-tab-{tab}"></div>
    {:else if tab === 'people'}
      <PeopleTab {s} />
    {:else if tab === 'roles'}
      <RolesTab {s} />
    {:else if tab === 'sharing'}
      <SharingTab {s} />
    {:else if tab === 'federation' && FederationTab.current}
      <FederationTab.current {s} ready={fedReady} />
    {:else if tab === 'ai' && AITab.current}
      <AITab.current {s} />
    {:else if tab === 'calendar' && CalendarTab.current}
      <CalendarTab.current {s} />
    {:else if tab === 'folders' && FoldersTab.current}
      <FoldersTab.current {s} />
    {:else if tab === 'tasks' && TasksTab.current}
      <TasksTab.current {s} />
    {:else if tab === 'projects' && ProjectsTab.current}
      <ProjectsTab.current {s} />
    {:else if tab === 'integrations' && IntegrationsTab.current}
      <IntegrationsTab.current {s} bind:this={integrations} />
    {:else}
      <div class="body waiting" role="tabpanel" id="vs-panel-{tab}" aria-labelledby="vs-tab-{tab}" data-loading={missing === tab ? undefined : ''}>
        {#if missing === tab}
          <div class="failed" role="alert" data-testid="tab-failed">
            <span>{reloadOnly ? tb.modal.tabReload : tb.modal.tabFailed}</span>
            {#if reloadOnly}<button type="button" class="ui-btn sm" onclick={reloadSafely}>{tb.modal.reload}</button>
            {:else}<button type="button" class="ui-btn sm" onclick={() => { focusTab(); fetchTab(tab); }}>{tb.modal.retry}</button>{/if}
          </div>
        {:else}<p class="placeholder" role="status">{tb.modal.loading}</p>{/if}
      </div>
    {/if}

    <SettingsConfirms {s} />
  </div>
</div>

<style>
  .book-page { flex: 1; min-height: 0; overflow-y: auto; outline: none; }
  .in { width: 100%; max-width: 780px; padding: var(--sp-6) var(--sp-5) 20vh; }
  /* The statuses table needs its columns. */
  .in.wide { max-width: 1060px; }
  .head h2 { margin: 0; font-size: var(--text-xl, 20px); font-weight: 650; letter-spacing: -0.01em; color: var(--color-text); }
  .who { margin: var(--sp-1) 0 var(--sp-3); font-size: var(--text-sm); line-height: 1.55; color: var(--ink-3); }
  .tabs { display: flex; flex-wrap: wrap; gap: 2px; margin: 0 calc(var(--sp-2) * -1); }
  .tab {
    height: 30px;
    padding: 0 var(--sp-2);
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--ink-2);
    font: inherit;
    font-size: var(--text-sm);
    cursor: pointer;
  }
  .tab:hover { background: var(--tint-hover); color: var(--color-text); }
  .tab.active { background: var(--tint-hover); color: var(--color-text); font-weight: 600; }
  .tab:focus-visible { outline: 2px solid var(--ring); outline-offset: -2px; }
  @media (max-width: 720px) {
    .in { padding: var(--sp-4) var(--sp-4) 20vh; }
    .tab { flex: none; height: 40px; }
    .tabs {
      flex-wrap: nowrap;
      overflow-x: auto;
      scrollbar-width: none;
      margin: 0 calc(var(--sp-4) * -1);
      padding: 0 var(--sp-5) 0 var(--sp-2);
      mask-image: linear-gradient(to right, #000 calc(100% - var(--sp-6)), transparent);
    }
  }
  .waiting { min-height: 160px; }
  .failed { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3); padding: var(--sp-4) 0; color: var(--ink-2); font-size: var(--text-sm); }

  /* The tab components and their confirm dialogs. */
  .book-page :global {
    .overlay {
      position: fixed;
      inset: 0;
      background: color-mix(in srgb, var(--color-overlay-bg) 55%, rgba(0, 0, 0, 0.45));
      display: flex;
      align-items: center;
      justify-content: center;
      z-index: 150;
      padding: 1rem;
    }
    .overlay.nested {
      z-index: 175;
      background: rgba(0, 0, 0, 0.4);
    }
    .panel {
      background: var(--color-background);
      border: 1px solid var(--hairline);
      border-radius: var(--radius-lg);
      box-shadow: var(--shadow-pop);
      animation: ui-rise 140ms var(--ease);
      width: min(640px, 100%);
      max-height: 86vh;
      display: flex;
      flex-direction: column;
      outline: none;
    }
    .panel.small {
      width: min(360px, 100%);
      padding: 1.1rem;
      gap: 0.6rem;
    }

    .row:focus { outline: none; }
    .row:focus-visible { outline: 2px solid var(--ring); outline-offset: 1px; background: var(--tint-active); }

    .body { padding: var(--sp-4) 0 0; }

    .rows {
      list-style: none;
      margin: 0.4rem 0 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
    }
    .row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.6rem;
      padding: 0.55rem 0.7rem;
      background: var(--color-overlay-bg, var(--color-background));
      border: 1px solid var(--hairline);
      border-radius: var(--radius);
    }
    .row.self {
      border-color: var(--color-primary);
    }
    /* Over, but it still says when and what: quiet ink, never faded. */
    .row.inactive .name { color: var(--ink-3); }
    .row.inactive .badge { padding: 0; border-color: transparent; background: none; color: var(--ink-3); }
    .row-main {
      display: flex;
      flex-direction: column;
      gap: 0.15rem;
      min-width: 0;
      flex: 1;
    }
    .name {
      color: var(--color-text);
      font-weight: 500;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .name.addr { white-space: normal; overflow-wrap: anywhere; }
    .meta {
      color: var(--color-text-dim, var(--color-muted));
      font-size: 0.75rem;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .caps-of { white-space: normal; }
    .caps-of summary { width: max-content; cursor: pointer; }
    .row-actions {
      display: flex;
      gap: 0.5rem;
      align-items: center;
      flex-shrink: 0;
      max-width: 50%;
    }

    .badge {
      background: var(--tint-hover);
      border: 1px solid var(--color-border, var(--color-muted));
      border-radius: 999px;
      padding: 0.05rem 0.45rem;
      font-size: 0.7rem;
      color: var(--ink-2);
      text-transform: lowercase;
    }
    .name .badge { margin-inline: 2px; vertical-align: 1px; }
    .chips-line { display: flex; flex-wrap: wrap; gap: var(--sp-1); }
    /* The kind shows on the edge; the word stays in readable ink. */
    .badge.owner { border-color: var(--accent-ink); }
    .badge.state-active { border-color: var(--color-info, var(--color-secondary)); }
    .badge.state-revoked { border-color: var(--color-error); }
    .badge.state-expired { border-color: var(--color-warning, var(--color-secondary)); }
    .badge.state-severed { border-color: var(--color-warning, var(--color-secondary)); }
    .badge.fed-home { border-color: var(--color-primary); }
    .badge.fed-follower { border-color: var(--color-secondary); }

    .select, .input {
      padding: 0.32rem 0.5rem;
      background: var(--color-background);
      border: 1px solid var(--color-border, var(--color-muted));
      border-radius: 4px;
      color: var(--color-text);
      font-family: inherit;
      font-size: 0.85rem;
      outline: none;
    }
    .select { min-width: 0; max-width: 100%; text-overflow: ellipsis; }
    .select:focus, .input:focus { border-color: var(--color-secondary); }
    .select:focus-visible, .input:focus-visible { box-shadow: var(--focus-ring); }

    /* A question in the row: a line of its own, its answers under it. */
    .row.asking { flex-wrap: wrap; }
    .row.asking .row-actions { display: contents; }
    .question { flex: 1 0 100%; display: flex; flex-direction: column; align-items: flex-end; gap: var(--sp-2); min-width: 0; }
    .question .ask { text-align: right; overflow-wrap: anywhere; }
    .answers { display: inline-flex; gap: var(--sp-2); }
    .ask { color: var(--ink-1); font-size: var(--text-sm); }
    .made:empty { display: none; }

    @media (pointer: coarse) {
      .link, .primary, .ui-btn, .ui-link { position: relative; }
      /* The finger's area, not the drawing. */
      .link::after, .primary::after, .ui-btn::after, .ui-link::after { content: ''; position: absolute; inset: -8px 0; }
      .select, .input, .ui-input { min-height: 40px; }
      label.inline, .choice { min-height: 40px; }
    }

    .role-readonly {
      font-size: 0.82rem;
      color: var(--color-text-dim, var(--color-muted));
    }

    .invite-bar {
      display: flex;
      gap: 0.6rem;
      align-items: center;
      flex-wrap: wrap;
      margin-bottom: 0.7rem;
    }
    .created-row {
      display: flex;
      gap: 0.5rem;
      align-items: center;
      flex: 1;
      min-width: 240px;
    }
    .created-row .select { flex: 1; }

    .create-form {
      display: flex;
      flex-direction: column;
      gap: 0.6rem;
      padding: 0.7rem;
      margin-bottom: 0.8rem;
      background: var(--color-overlay-bg, var(--color-background));
      border: 1px solid var(--color-border, var(--color-muted));
      border-radius: 6px;
    }
    .form-row {
      display: grid;
      grid-template-columns: 1fr 1fr 1.5fr;
      gap: 0.5rem;
    }
    .form-row.two {
      grid-template-columns: 2fr 1fr;
    }
    .fed-section {
      margin-top: 1.1rem;
    }
    .token-once {
      margin-bottom: 0.7rem;
    }
    .form-row label, .create-form > label {
      display: flex;
      flex-direction: column;
      gap: 0.2rem;
      font-size: 0.78rem;
      color: var(--color-text-dim, var(--color-muted));
    }
    .form-actions {
      display: flex;
      gap: 0.5rem;
      align-items: center;
    }

    .primary {
      padding: 0.4rem 0.85rem;
      background: var(--color-primary);
      border: none;
      border-radius: 4px;
      color: var(--color-background);
      font-family: inherit;
      font-size: 0.85rem;
      font-weight: 600;
      cursor: pointer;
    }
    .primary.danger { background: var(--color-error); }
    /* Off: neutral, so it can't be taken for a washed-out blue or red one. */
    .primary:disabled, .primary[aria-disabled='true'] { background: var(--surface-2); color: var(--ink-3); cursor: not-allowed; }
    /* Off, but reachable: `.why` under it says what is missing. */
    .ui-btn[aria-disabled='true'] { opacity: 0.5; cursor: not-allowed; }
    .why { margin: 0; color: var(--ink-3); font-size: var(--text-xs); }

    .link {
      background: transparent;
      border: none;
      color: var(--color-secondary);
      font-family: inherit;
      font-size: 0.85rem;
      cursor: pointer;
      min-height: 24px;
      padding: 0 0.3rem;
    }
    .link:hover { text-decoration: underline; }
    .link.danger { color: var(--color-error); }
    .link:disabled { opacity: 0.5; cursor: not-allowed; }

    .hint {
      color: var(--color-text-dim, var(--color-muted));
      font-size: 0.8rem;
      margin: 0;
    }

    .owner-zone {
      margin-top: 1rem;
      padding: 0.7rem;
      border: 1px solid var(--color-border, var(--color-muted));
      border-radius: 6px;
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
    }
    .owner-zone h3, .body h3 {
      margin: 0;
      font-size: 0.85rem;
      font-weight: 600;
      color: var(--color-text);
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .body > h3 { margin: var(--sp-6) 0 var(--sp-2); }
    .body > h3:first-child { margin-top: 0; }
    .body > p.hint { margin: var(--sp-2) 0 var(--sp-3); }
    .body > h3 + p.hint { margin-top: 0; }
    .owner-zone .error { padding: 0; text-align: left; }

    .provenance { margin-bottom: 0.9rem; }

    .success {
      margin-top: 0.2rem;
      padding: 0.55rem 0.7rem;
      border: 1px solid var(--color-info, var(--color-secondary));
      border-radius: 6px;
      color: var(--color-info, var(--color-secondary));
      font-size: 0.85rem;
    }
    .placeholder, .error {
      padding: 1.1rem;
      text-align: center;
      color: var(--color-text-dim, var(--color-muted));
      font-size: 0.85rem;
    }
    .error { color: var(--color-error); }

    .caps {
      border: 1px solid var(--color-border, var(--color-muted));
      border-radius: 6px;
      padding: 0.55rem 0.7rem;
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
      gap: 0.6rem 1rem;
    }
    .caps legend {
      font-size: 0.78rem;
      color: var(--color-text-dim, var(--color-muted));
      text-transform: uppercase;
      letter-spacing: 0.04em;
      padding: 0 0.3rem;
    }
    .cap-group {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
    }
    .cap-group-title {
      font-size: 0.7rem;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--color-text-dim, var(--color-muted));
      margin-bottom: 0.1rem;
    }
    .cap-row {
      display: grid;
      grid-template-columns: auto 1fr auto;
      align-items: center;
      gap: 0.4rem;
      font-size: 0.85rem;
      color: var(--color-text);
      cursor: pointer;
    }
    .cap-label { white-space: nowrap; }
    .cap-id {
      font-size: 0.7rem;
      color: var(--color-text-dim, var(--color-muted));
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    }
    .fed-mode, .fed-publish { border: 1px solid var(--hairline); border-radius: var(--radius); padding: 8px 12px; display: grid; gap: 6px; margin: 0; }
    .fed-mode legend, .fed-publish legend { font-size: var(--text-xs); color: var(--color-text-dim); padding: 0 4px; }
    /* The words wrap beside their mark, never under it. */
    label.inline { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 6px; }
    label.inline .input { grid-column: 2; }
    .consent-text { margin: 4px 0 0; padding: 8px 10px; border-radius: var(--radius); background: color-mix(in srgb, var(--color-warning) 12%, transparent); font-size: var(--text-xs); line-height: 1.5; }
    /* No room beside the name: under it, and the name in full. */
    @media (max-width: 640px) {
      .row { flex-wrap: wrap; }
      .row-main { flex-basis: 100%; }
      .question { align-items: stretch; }
      .question .ask { text-align: left; }
      .answers { align-self: flex-end; }
      .row-actions { max-width: 100%; flex-shrink: 1; }
      .row .name, .row .meta { white-space: normal; overflow-wrap: anywhere; }
      .link { min-height: 36px; }
      .form-row, .form-row.two { grid-template-columns: minmax(0, 1fr); }
      .form-actions { flex-wrap: wrap; }
      .cap-label { white-space: normal; }
    }
  }
</style>
