<script lang="ts">
  // The account switcher (LUMI-363; `Space u`, the account chip): the
  // accounts on this device by server, then "Adicionar conta" and
  // "Gerenciar contas". Keys are the `picker` context: letters move while
  // the filter is empty and filter once it has text; `x` asks to sign out.
  // The cursor opens on the account used before, so `Space u Enter` goes
  // back and forth.
  import { onMount, tick } from 'svelte';
  import { accounts, type Account } from '../lib/accounts.svelte.ts';
  import { accountDisplay } from '../lib/account-display.ts';
  import { goToAccount } from '../lib/account-switch.ts';
  import { books } from '../lib/books.svelte.ts';
  import { captureFocus, trapTab } from '../lib/list-keys.ts';
  import { matches } from '../lib/list-motion.ts';
  import { motionAllowed } from '../lib/motion.ts';
  import { bundleMarkdown, downloadText, exportFilename, offline } from '../lib/offline.svelte.ts';
  import type { RescuedText } from '../lib/offline-store.ts';
  import { pickerKey } from '../lib/projects2/nav/picker-keys.ts';
  import { SERVER_LOCKED } from '../lib/fixed-server.ts';
  import { serverLabel } from '../lib/serverurl.ts';
  import { uiState } from '../lib/uistate.svelte.ts';
  import { fmt, plural } from '../lib/i18n/core.svelte.ts';
  import t from '../lib/i18n/catalog/accountSwitch.ts';
  import tb from '../lib/i18n/catalog/books.ts';

  type Row = { id: string; account?: Account };

  const now = $derived(books.activeAccountKey());
  let query = $state('');
  let at = $state(0);
  let input = $state<HTMLInputElement | null>(null);
  let sheet = $state<HTMLElement | null>(null);
  let ask = $state<{ account: Account; items: RescuedText[]; unchecked: boolean } | null>(null);
  let leaving = $state(false);

  /** Accounts by server, servers in the order they were added. */
  const groups = $derived.by(() => {
    const by = new Map<string, Account[]>();
    for (const a of accounts.list) by.set(a.server_url, [...(by.get(a.server_url) ?? []), a]);
    return [...by].map(([server, all]) => ({
      server,
      total: all.length,
      rows: all.filter((a) => !query.trim() || matches(`@${a.username} ${a.display_name} ${SERVER_LOCKED ? '' : serverLabel(server)} ${books.lastBookOf(a.key)?.name ?? ''}`, query)),
    })).filter((g) => g.rows.length);
  });
  const rows = $derived<Row[]>([...groups.flatMap((g) => g.rows.map((a) => ({ id: a.key, account: a }))), { id: 'add' }, { id: 'manage' }]);
  const cur = $derived(rows[Math.min(at, rows.length - 1)]);

  /** Right side of a row: what is true of it, else the book that opens. */
  function marks(a: Account): { text: string; warn?: boolean }[] {
    const out: { text: string; warn?: boolean }[] = [];
    if (a.status === 'needs_login') out.push({ text: t.expired, warn: true });
    if (offline.hasUnsent(a)) out.push({ text: t.unsent, warn: true });
    if (a.key === now) out.push({ text: t.current });
    else if (!out.length) out.push({ text: books.lastBookOf(a.key)?.name ?? t.noBook });
    return out;
  }
  const initials = (a: Account): string => (a.display_name || a.username).split(/\s+/).slice(0, 2).map((w) => w[0] ?? '').join('').toUpperCase();

  // Under the chip on a wide screen; the sheet's own place otherwise.
  let place = $state('');
  const restore = captureFocus();
  onMount(() => {
    const want = books.previousAccount ?? accounts.list.find((a) => a.key !== now)?.key ?? now;
    at = Math.max(0, rows.findIndex((r) => r.id === want));
    const chip = document.querySelector('[data-testid="account-chip"]')?.getBoundingClientRect();
    if (chip?.width && chip.top >= 0 && innerWidth > 720) place = `position: fixed; left: ${Math.min(chip.left, innerWidth - 416)}px; top: ${chip.bottom + 4}px;`;
    void tick().then(() => input?.focus());
    // Back to where the keyboard was, unless a view already took it.
    return () => void tick().then(() => { if (!document.activeElement || document.activeElement === document.body) restore(); });
  });

  function close(): void {
    uiState.accountSwitcher = false;
  }
  function move(d: number): void {
    at = Math.max(0, Math.min(rows.length - 1, Math.min(at, rows.length - 1) + d));
    void tick().then(() => sheet?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' }));
  }
  function choose(r: Row | undefined): void {
    if (!r) return;
    close();
    if (r.id === 'add') uiState.openAddServer();
    else if (r.id === 'manage') uiState.openSettings('accounts');
    else if (r.id !== now) goToAccount(r.id);
  }

  const unsentOf = async (a: Account): Promise<{ items: RescuedText[]; unchecked: boolean }> =>
    a.user_id ? offline.unsentOf(a).catch(() => ({ items: [], unchecked: true })) : { items: [], unchecked: false };

  async function askSignOut(a: Account): Promise<void> {
    ask = { account: a, ...(await unsentOf(a)) };
    await tick();
    sheet?.querySelector<HTMLElement>('[data-cancel]')?.focus();
  }
  function keep(): void {
    ask = null;
    void tick().then(() => input?.focus());
  }
  async function signOut(): Promise<void> {
    if (!ask || leaving) return;
    leaving = true;
    const { account } = ask;
    try {
      // Read again: the text may have changed since the question came up.
      const now = await unsentOf(account);
      // Storage that stopped answering: what the question listed counts too.
      const items = now.unchecked ? [...now.items, ...ask.items.filter((x) => !now.items.some((i) => i.vaultID === x.vaultID && i.noteID === x.noteID && i.text === x.text))] : now.items;
      if (items.length) downloadText(exportFilename(items), bundleMarkdown(items));
      await accounts.signOut(account.key);
    } finally {
      leaving = false;
    }
    if (accounts.list.length === 0) return close();
    at = Math.min(at, rows.length - 1);
    keep();
  }

  function onkey(e: KeyboardEvent): void {
    e.stopPropagation();
    if (ask) {
      if (trapTab(e, sheet)) return;
      const other = e.key === 'h' || e.key === 'l' || e.key === 'ArrowLeft' || e.key === 'ArrowRight';
      if (e.key === 'Escape' || e.key === 'q') keep();
      else if (other) (e.key === 'h' || e.key === 'ArrowLeft' ? sheet?.querySelector<HTMLElement>('[data-cancel]') : sheet?.querySelector<HTMLElement>('[data-out]'))?.focus();
      else return;
      e.preventDefault();
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      return move(e.shiftKey ? -1 : 1);
    }
    const c = pickerKey(e, { query: query !== '', row: cur?.account ? 'account' : undefined });
    if (!c) return;
    e.preventDefault();
    switch (c.command) {
      case 'palette.next': return move(1);
      case 'palette.prev': return move(-1);
      case 'cursor.bottom': return move(rows.length);
      case 'palette.run': return choose(cur);
      case 'accounts.signout': return void askSignOut(cur!.account!);
      case 'picker.clear': query = ''; at = 0; return;
      case 'palette.close': return close();
    }
  }
</script>

{#snippet item(r: Row)}
  {@const i = rows.findIndex((x) => x.id === r.id)}
  {@const a = r.account}
  <button type="button" role="option" id="acct-{i}" class="row" class:sel={cur?.id === r.id} aria-selected={cur?.id === r.id} aria-current={a && a.key === now ? 'true' : undefined} tabindex="-1" data-testid="account-row" data-key={r.id} onpointermove={(e) => { if (e.movementX || e.movementY) at = i; }} onclick={() => choose(r)}>
    {#if a}
      <span class="face" class:warn={a.status === 'needs_login'} class:now={a.key === now} aria-hidden="true">{initials(a)}</span>
      <span class="who"><b>@{a.username}</b>{#if a.display_name && a.display_name !== a.username}<small>{a.display_name}</small>{/if}</span>
      <span class="st">{#each marks(a) as s (s.text)}<span class:warn={s.warn}>{s.text}</span>{/each}</span>
    {:else}
      <span class="face plain" aria-hidden="true">{r.id === 'add' ? '+' : '…'}</span>
      <span class="who"><b>{r.id === 'add' ? t.add : t.manage}</b></span>
    {/if}
  </button>
{/snippet}

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="ui-scrim" class:anchored={!!place} role="presentation" onclick={close}>
  <div class="ui-sheet acs" class:anim={motionAllowed()} style={place} bind:this={sheet} role="dialog" aria-modal="true" aria-label={ask ? t.signOut : t.title} tabindex="-1" onclick={(e) => e.stopPropagation()} onkeydown={onkey} data-testid="account-switcher">
    {#if ask}
      {@const who = accountDisplay(accounts.list, ask.account)}
      <div class="ask" data-testid="account-signout">
        <h2>{fmt(t.askOut, { account: who })}</h2>
        {#if ask.items.length}<p class="warn">{plural(t.outUnsent, new Set(ask.items.map((i) => `${i.vaultID}|${i.noteID}`)).size)}</p>{/if}
        {#if ask.unchecked}<p class="warn" data-testid="signout-unchecked">{t.outUnchecked}</p>{/if}
        <p>{t.outWipes}</p>
        {#if accounts.list.length > 1}<p>{t.outOthers}</p>{/if}
        <div class="acts">
          <button type="button" class="ui-btn sm" data-cancel onclick={keep}>{tb.list.cancel} <kbd>Esc</kbd></button>
          <button type="button" class="ui-btn sm danger" data-out disabled={leaving} onclick={() => void signOut()}>{ask.items.length ? t.outDownload : t.out}</button>
        </div>
      </div>
    {:else}
      <div class="q">
        <input bind:this={input} bind:value={query} oninput={() => (at = 0)} type="text" placeholder="{t.title} · {t.filter}" aria-label={t.title} role="combobox" aria-expanded="true" aria-controls="acct-list" aria-activedescendant="acct-{Math.min(at, rows.length - 1)}" autocomplete="off" spellcheck="false" />
      </div>
      <div class="list" id="acct-list" role="listbox" aria-label={t.title}>
        {#each groups as g (g.server)}
          {#if !SERVER_LOCKED}<div class="srv" role="presentation"><span>{serverLabel(g.server)}</span>{#if g.total > 1}<span>{plural(t.onServer, g.total)}</span>{/if}</div>{/if}
          {#each g.rows as a (a.key)}{@render item({ id: a.key, account: a })}{/each}
        {:else}
          <p class="none">{t.none}</p>
        {/each}
        <div class="more" role="presentation">{@render item({ id: 'add' })}{@render item({ id: 'manage' })}</div>
      </div>
      <footer aria-hidden="true">
        <span><kbd>j</kbd> <kbd>k</kbd> {t.move}</span>
        <span><kbd>Enter</kbd> {t.go}</span>
        {#if cur?.account}<span><kbd>x</kbd> {t.signOut}</span>{/if}
        <span><kbd>Esc</kbd> {t.back}</span>
      </footer>
    {/if}
  </div>
</div>

<style>
  .anchored { background: transparent; -webkit-backdrop-filter: none; backdrop-filter: none; }
  .acs { width: min(400px, calc(100vw - 16px)); max-height: min(560px, 80vh); display: flex; flex-direction: column; overflow: hidden; }
  .acs.anim { animation: settle-in var(--spring-snappy-ms) var(--spring-snappy) both; }
  .q { padding: 10px 12px; border-bottom: 1px solid var(--hairline-soft); }
  input { all: unset; box-sizing: border-box; width: 100%; font-size: var(--text-sm); }
  .list { overflow-y: auto; padding: 6px; min-height: 0; }
  .srv { display: flex; justify-content: space-between; gap: 8px; padding: 8px 8px 2px; font-size: var(--text-xs); color: var(--ink-3); }
  .row { all: unset; box-sizing: border-box; width: 100%; display: flex; align-items: center; gap: 10px; padding: 6px 8px; border-radius: var(--radius); cursor: pointer; font-size: var(--text-sm); }
  .row.sel { background: var(--accent-wash); box-shadow: inset 2px 0 0 var(--accent); }
  .face { flex: none; width: 22px; height: 22px; display: grid; place-items: center; border-radius: 50%; background: var(--surface-2); font-size: 9px; font-weight: 650; color: var(--ink-2); }
  .face.now { background: var(--accent-soft); color: var(--accent-ink); }
  .face.warn { box-shadow: 0 0 0 1.5px var(--color-warning); }
  .face.plain { background: transparent; font-size: var(--text-sm); }
  .who { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .who b, .who small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .who b { font-weight: 600; }
  .who small { font-size: var(--text-xs); color: var(--ink-3); }
  .st { max-width: 48%; display: flex; flex-direction: column; align-items: flex-end; font-size: var(--text-xs); color: var(--ink-3); }
  .st span { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .warn, .st .warn { color: var(--color-warning); }
  .more { margin-top: 6px; padding-top: 6px; border-top: 1px solid var(--hairline-soft); }
  .none { margin: 8px; font-size: var(--text-sm); color: var(--ink-3); }
  footer { display: flex; flex-wrap: wrap; gap: 4px 12px; padding: 8px 12px; border-top: 1px solid var(--hairline-soft); font-size: var(--text-xs); color: var(--ink-3); }
  .ask { padding: 18px; }
  .ask h2 { margin: 0 0 10px; font-size: var(--text-base); }
  .ask p { margin: 0 0 6px; font-size: var(--text-sm); color: var(--ink-2); }
  .ask p.warn { color: var(--color-warning); }
  .acts { display: flex; justify-content: flex-end; gap: 8px; margin-top: 14px; }
</style>
