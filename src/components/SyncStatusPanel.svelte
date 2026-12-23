<script lang="ts">
  // The sync popover's details (SPEC-LIVROS §4.3, web): server, account,
  // role, state; last sync; cursor/head; alternates; last 5 errors;
  // [Tentar agora] [Entrar] [Trocar servidor…] [Desligar]; rename
  // (vault.manage). Lazy chunk: SyncStatusPopover loads it on first open.
  import { onMount, tick } from 'svelte';
  import { books } from '../lib/books.svelte.ts';
  import { sync } from '../lib/sync.svelte.ts';
  import { accounts } from '../lib/accounts.svelte.ts';
  import { vaultMembers } from '../lib/vaultmembers.svelte.ts';
  import { offline } from '../lib/offline.svelte.ts';
  import { uiState } from '../lib/uistate.svelte.ts';
  import { SERVER_LOCKED } from '../lib/fixed-server.ts';
  import { serverLabel, isInsecure } from '../lib/serverurl.ts';
  import { stateLabel } from '../lib/bookstatus.ts';
  import { fmt, plural } from '../lib/i18n/core.svelte.ts';
  import t from '../lib/i18n/catalog/syncPanel.ts';
  import ts from '../lib/i18n/catalog/sync.ts';
  import tc from '../lib/i18n/catalog/common.ts';
  import { errorMessage } from '../lib/error-message.ts';
  import type { Alternate, Book } from '../lib/books-model.ts';
  import { isTextTarget, newChord, rovingKey, trapTab } from '../lib/list-keys.ts';

  interface Props {
    book: Book;
    status: NonNullable<ReturnType<typeof sync.statusOf>>;
    /** Close and hand focus back to the indicator. */
    onclose: () => void;
    /** Close without moving focus (an action that leaves the book). */
    ondismiss: () => void;
  }
  let { book, status, onclose, ondismiss }: Props = $props();

  let showAlts = $state(false);
  let confirmUnlink = $state(false);
  let renameValue = $state(untrackName());
  let renameErr = $state<string | null>(null);
  let renaming = $state(false);
  let panelEl = $state<HTMLElement | null>(null);
  const chord = newChord();
  let now = $state(Date.now());

  function untrackName(): string {
    return book?.name ?? '';
  }

  const acctKey = $derived(books.accountKeyOf(book));
  const acct = $derived(acctKey ? accounts.get(acctKey) : null);
  const vinfo = $derived(books.info[book.vault_id]);
  const cu = $derived(sync.catchUp[book.id] ?? { cursor: 0, head: 0 });
  const errs = $derived(sync.errors[book.id] ?? []);
  const alts = $derived<Alternate[]>(books.alternates[book.vault_id] ?? []);
  const lastSync = $derived(sync.lastSyncedAt[book.id]);
  const feed = $derived(acctKey ? sync.feedOf(acctKey) : null);
  const canManage = $derived(vaultMembers.vaultID === book.vault_id && vaultMembers.userHasCapability(acct?.user_id, 'vault.manage'));

  function ago(ts: number | undefined, ref: number): string {
    const a = t.ago;
    if (!ts) return a.never;
    const s = Math.max(0, Math.round((ref - ts) / 1000));
    if (s < 10) return a.now;
    if (s < 60) return fmt(a.seconds, { n: s });
    const m = Math.round(s / 60);
    if (m < 60) return fmt(a.minutes, { n: m });
    const h = Math.round(m / 60);
    return h < 24 ? fmt(a.hours, { n: h }) : fmt(a.days, { n: Math.round(h / 24) });
  }

  onMount(() => {
    void tick().then(() => panelEl?.focus());
  });

  // Keyboard: j/k (↓/↑) walk the actions, gg/G jump, Enter runs the
  // focused one, Esc / q (outside the rename field) closes and returns
  // focus to the indicator; Tab cycles inside.
  function onKey(e: KeyboardEvent): void {
    e.stopPropagation();
    if (trapTab(e, panelEl)) return;
    if (e.key === 'Escape' || (e.key === 'q' && !e.ctrlKey && !e.metaKey && !isTextTarget(e.target))) {
      e.preventDefault();
      onclose();
      return;
    }
    rovingKey(e, panelEl, 'button:not([disabled])', null, { chord });
  }

  async function rename(): Promise<void> {
    if (!renameValue.trim() || renameValue.trim() === book.name) return;
    renaming = true;
    renameErr = null;
    try {
      await books.rename(book.id, renameValue);
    } catch (e) {
      renameErr = errorMessage(e);
    } finally {
      renaming = false;
    }
  }

  /** Unsent edits of an account that must sign in first do not go out after
   *  the switch: said before it happens. */
  const staying = $derived(acct?.status === 'needs_login' && sync.pendingCount(book) > 0);

  function switchTo(a: Alternate): void {
    const id = book.id;
    books.switchServer(id, a);
    sync.resetBook(id);
    ondismiss();
  }

  function signIn(): void {
    ondismiss();
    uiState.openSignIn(book.server_url, book.account);
  }

  function unlink(): void {
    ondismiss();
    books.removeFromList(book.id);
  }
</script>

<div
  bind:this={panelEl}
  class="panel"
  id="sync-status-panel"
  role="dialog"
  aria-label={ts.popover.title}
  data-testid="sync-panel"
  tabindex="-1"
  onkeydown={onKey}
>
  <dl>
    <dt>{t.popover.state}</dt>
    <dd data-testid="sync-state">{stateLabel(status.state)}{#if status.reason} — {status.reason}{/if}</dd>
    {#if status.pending}
      <dt>{t.popover.pending}</dt>
      <dd data-testid="sync-pending">{t.popover.pendingDetail}{#if sync.pendingCount(book) > 0} ({plural(tc.count.notes, sync.pendingCount(book))}){/if}</dd>
    {/if}
    {#if offline.withheldCount(book.vault_id) > 0}
      <dt>{t.popover.withheld}</dt>
      <dd data-testid="sync-withheld">{plural(t.popover.withheldDetail, offline.withheldCount(book.vault_id))}</dd>
    {/if}
    {#if !SERVER_LOCKED}
      <dt>{t.popover.server}</dt>
      <dd>{serverLabel(book.server_url)}{#if isInsecure(book.server_url)}&nbsp;<span class="warn">{t.popover.unencrypted}</span>{/if}</dd>
    {/if}
    <dt>{t.popover.account}</dt>
    <dd>{book.account}{#if acct?.status === 'needs_login'}&nbsp;<span class="warn">{t.popover.needsLogin}</span>{/if}</dd>
    {#if vinfo?.role}<dt>{t.popover.role}</dt><dd>{vinfo.role}</dd>{/if}
    <dt>{t.popover.lastSync}</dt>
    <dd>{ago(lastSync, now)}</dd>
    <dt>cursor/head</dt>
    <dd>{cu?.cursor ?? 0}/{cu?.head ?? 0}</dd>
    {#if feed?.state === 'disabled'}
      <dt>{t.popover.feed}</dt>
      <dd>{t.popover.feedDisabled}</dd>
    {/if}
  </dl>

  {#if alts.length > 0}
    <div class="section">
      <div class="section-title">{t.popover.alternates}</div>
      <ul>
        {#each alts as a (a.server_url + '#' + a.account)}
          <li>
            {SERVER_LOCKED ? a.account : `${serverLabel(a.server_url)} · ${a.account}`}{#if a.federation_role} · {a.federation_role === 'home' ? t.popover.home : a.federation_role === 'mirror' ? t.popover.mirror : t.popover.follower}{/if}
            {#if showAlts}<button type="button" class="link-button" onclick={() => switchTo(a)}>{t.popover.useThis}</button>{/if}
          </li>
        {/each}
      </ul>
      {#if showAlts}
        {#if staying}<p class="note warn" role="status" data-testid="switch-unsent">{fmt(t.popover.switchUnsent, { account: book.account })}</p>{/if}
        <p class="note">{t.popover.switchNote}</p>
      {/if}
    </div>
  {/if}

  {#if errs.length > 0}
    <div class="section">
      <div class="section-title">{t.popover.lastErrors}</div>
      <ul class="errors">
        {#each [...errs].reverse() as e (e.at + e.message)}
          <li>{ago(e.at, now)}: {e.message}</li>
        {/each}
      </ul>
    </div>
  {/if}

  <div class="section">
    <label class="section-title" for="book-rename">{t.popover.bookName}</label>
    <div class="rename-row">
      <input
        id="book-rename"
        class="input"
        type="text"
        bind:value={renameValue}
        disabled={!canManage || renaming || sync.isOffline(book)}
        onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void rename(); } }}
      />
      <button type="button" class="link-button" disabled={!canManage || renaming || sync.isOffline(book)} onclick={() => void rename()}>{t.popover.rename}</button>
    </div>
    {#if !canManage}
      <p class="note">{t.popover.renameNeedsManage}</p>
    {:else if sync.isOffline(book)}
      <p class="note">{t.popover.offlineUnavailable}</p>
    {/if}
    {#if renameErr}<p class="err">{renameErr}</p>{/if}
  </div>

  <div class="actions">
    <button type="button" class="link-button" onclick={() => { sync.retryBook(book); now = Date.now(); }}>{t.popover.retryNow}</button>
    {#if status.state === 'needs_login'}
      <button type="button" class="link-button" onclick={signIn}>{t.popover.signIn}</button>
    {/if}
    {#if alts.length > 0}
      <button type="button" class="link-button" onclick={() => (showAlts = !showAlts)}>{t.popover.switchServer}</button>
    {/if}
    {#if confirmUnlink}
      <span class="note">{t.popover.unlinkNote}</span>
      <button type="button" class="link-button danger" onclick={unlink}>{t.popover.removeFromList}</button>
      <button type="button" class="link-button" data-unlink-cancel onclick={() => { confirmUnlink = false; void tick().then(() => panelEl?.querySelector<HTMLElement>('[data-unlink]')?.focus()); }}>{t.popover.cancel}</button>
    {:else}
      <button type="button" class="link-button" data-unlink onclick={() => { confirmUnlink = true; void tick().then(() => panelEl?.querySelector<HTMLElement>('[data-unlink-cancel]')?.focus()); }}>{t.popover.unlink}</button>
    {/if}
  </div>
</div>

<style>
  .panel {
    position: absolute;
    right: 0;
    top: calc(100% + 6px);
    z-index: 60;
    width: min(360px, 90vw);
    background: var(--color-background);
    border: 1px solid var(--hairline);
    border-radius: var(--radius);
    box-shadow: var(--shadow-pop);
    animation: ui-rise 120ms var(--ease);
    padding: 0.8rem 0.9rem;
    font-size: 0.82rem;
    color: var(--color-text);
    outline: none;
    text-align: left;
  }
  @media (max-width: 640px) {
    /* A phone: under the whole bar, inside the screen (the bar is the
       container here, see SyncStatusPopover), with its own scroll. */
    .panel {
      left: var(--sp-3);
      right: var(--sp-3);
      width: auto;
      max-height: calc(100dvh - 2 * var(--topbar-h) - 64px);
      overflow-y: auto;
    }
  }
  dl {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: 0.25rem 0.75rem;
    margin: 0;
  }
  dt {
    color: var(--color-text-dim, var(--color-muted));
  }
  dd {
    margin: 0;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .section {
    margin-top: 0.7rem;
  }
  .section-title {
    display: block;
    color: var(--color-text-dim, var(--color-muted));
    font-size: 0.74rem;
    margin-bottom: 0.2rem;
  }
  ul {
    margin: 0;
    padding-left: 1rem;
  }
  .errors li {
    color: var(--color-error);
    overflow-wrap: anywhere;
  }
  .rename-row {
    display: flex;
    gap: 0.5rem;
    align-items: center;
  }
  .input {
    flex: 1;
    padding: 0.3rem 0.5rem;
    background: var(--color-overlay-bg, var(--color-background));
    border: 1px solid var(--color-border, var(--color-muted));
    border-radius: 4px;
    color: var(--color-text);
    font-family: inherit;
    font-size: 0.82rem;
  }
  .note {
    margin: 0.25rem 0 0;
    color: var(--color-text-dim, var(--color-muted));
    font-size: 0.74rem;
  }
  .err {
    margin: 0.25rem 0 0;
    color: var(--color-error);
  }
  .warn {
    color: var(--color-warning, var(--color-secondary));
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem;
    margin-top: 0.8rem;
    padding-top: 0.6rem;
    border-top: 1px solid var(--color-separator, var(--color-border));
  }
  .link-button {
    background: transparent;
    border: none;
    color: var(--color-secondary);
    font-family: inherit;
    font-size: 0.82rem;
    cursor: pointer;
    padding: 0;
  }
  .link-button:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .link-button.danger {
    color: var(--color-error);
  }
  .link-button:hover:not(:disabled) { text-decoration: underline; text-underline-offset: 3px; }
  .link-button:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; border-radius: 3px; }
</style>
