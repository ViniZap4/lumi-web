<script lang="ts">
  // "Entrar com minha organização" (SPEC-ENTERPRISE §22): the way in for a
  // provider the server does not name in public, by the organization's link
  // (`#/entrar/<code>`) or by its domain. Lazy: only for a server that says
  // `sso_find: true`.
  //
  // What is found is always shown by name and asked about, one result
  // included: a mistyped domain may be another organization's, and its
  // provider would ask the person for a password.
  import { onDestroy, tick, untrack } from 'svelte';
  import { findByCode, findByDomain, type FoundProvider } from '../../lib/multi-org-api.ts';
  import { forgetProvider, usedProvider } from '../../lib/sso-used.ts';
  import ProviderMark from './ProviderMark.svelte';
  import { describe } from '../../lib/auth-second.ts';
  import { uiState } from '../../lib/uistate.svelte.ts';
  import { sameServer } from '../../lib/serverurl.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';
  import ts from '../../lib/i18n/catalog/sso.ts';

  interface Props {
    /** The server the person named, normalised. */
    server: string;
    disabled?: boolean;
    onstart: (p: FoundProvider) => Promise<void>;
    /** The server has no lookup any more: back to its public list. */
    onoff: () => void;
  }
  const { server, disabled = false, onstart, onoff }: Props = $props();

  let open = $state(false);
  let typed = $state('');
  let busy = $state(false);
  let found = $state<FoundProvider[]>([]);
  let none = $state(false);
  let error = $state<string | null>(null);
  let last = $state.raw<(() => Promise<FoundProvider[] | null>) | null>(null);
  let used = $state.raw<FoundProvider | null>(null);

  let question = $state<HTMLElement | null>(null);
  let field = $state<HTMLInputElement | null>(null);
  let opener = $state<HTMLButtonElement | null>(null);
  let turn = 0;
  onDestroy(() => void turn++);

  function clear(): void {
    turn++;
    busy = none = false;
    found = [];
    error = last = null;
  }

  // Another server: what the first one answered says nothing of it.
  $effect(() => {
    used = usedProvider(server);
    untrack(clear);
  });

  // A followed link: its code goes to the server it started from, and nowhere
  // else. While the field names another one, it waits.
  $effect(() => {
    const code = uiState.orgCode;
    if (code === null || !sameServer(uiState.orgServer, server)) return;
    const url = server;
    uiState.orgCode = null;
    untrack(() => void look(() => findByCode(url, code)));
  });

  async function look(ask: () => Promise<FoundProvider[] | null>): Promise<void> {
    clear();
    const mine = turn;
    busy = true;
    last = ask;
    try {
      const list = await ask();
      if (mine !== turn) return;
      if (list === null) return onoff();
      found = list;
      none = list.length === 0;
    } catch (e) {
      if (mine === turn) error = describe(e);
    } finally {
      if (mine === turn) busy = false;
    }
    if (mine !== turn || found.length === 0) return;
    await tick();
    // To the question, not to the button: an Enter still held answers
    // nothing. And never away from a field with something written in it.
    const at = document.activeElement;
    const writing = at instanceof HTMLInputElement && at !== field && at.type !== 'checkbox' && at.value !== '';
    if (!writing) question?.focus();
  }

  function submit(e: Event): void {
    e.preventDefault();
    if (busy || !typed.trim()) return;
    const [url, what] = [server, typed];
    void look(() => findByDomain(url, what));
  }

  async function show(): Promise<void> {
    open = true;
    await tick();
    field?.focus();
  }

  async function hide(): Promise<void> {
    open = false;
    typed = '';
    clear();
    await tick();
    opener?.focus();
  }

  function onKey(e: KeyboardEvent): void {
    if (e.key !== 'Escape' || (!open && found.length === 0)) return;
    e.preventDefault();
    e.stopPropagation(); // not the window that holds the sign-in
    void hide();
  }

  async function start(e: MouseEvent, p: FoundProvider): Promise<void> {
    const btn = e.currentTarget as HTMLButtonElement;
    await onstart(p);
    await tick();
    // Disabled while the server was asked: the focus was lost.
    if (btn.isConnected && document.activeElement === document.body) btn.focus();
  }

  async function forget(): Promise<void> {
    forgetProvider(server);
    used = null;
    await tick();
    (opener ?? field)?.focus();
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="org" onkeydown={onKey} data-testid="org-sign-in">
  {#if used && found.length === 0}
    {@const p = used}
    <button class="ui-btn wide" type="button" {disabled} data-used={p.id} onclick={(e) => void start(e, p)}><ProviderMark of={p} />{fmt(ts.sso.with, { name: p.display_name })}</button>
    <p class="hint">{ts.org.used} <button type="button" class="ui-link" {disabled} onclick={() => void forget()}>{ts.org.forget}</button></p>
  {/if}
  {#if !open}
    <button class="ui-btn wide" type="button" bind:this={opener} {disabled} aria-expanded="false" onclick={() => void show()}>{ts.org.open}</button>
  {:else}
    <form class="find" onsubmit={submit} aria-busy={busy}>
      <label class="ui-label" for="lumi-org-domain">{ts.org.label}</label>
      <div class="line">
        <input
          id="lumi-org-domain"
          class="ui-input"
          type="text"
          inputmode="email"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          placeholder={ts.org.placeholder}
          aria-describedby="lumi-org-hint"
          bind:this={field}
          bind:value={typed}
          oninput={clear}
          {disabled}
        />
        <button class="ui-btn" type="submit" {disabled}>{ts.org.go}</button>
      </div>
      <p class="hint" id="lumi-org-hint">{ts.org.hint}</p>
    </form>
  {/if}
  {#if busy}
    <p class="hint" role="status">{ts.org.looking}</p>
  {:else if none}
    <p class="said" role="alert" data-testid="org-none">{ts.org.none}</p>
  {:else if error}
    <div class="said" role="alert">
      {error}
      <button type="button" class="ui-link" onclick={() => last && void look(last)}>{ts.org.retry}</button>
    </div>
  {/if}
  {#if found.length > 0}
    <p class="said ask" tabindex="-1" bind:this={question} data-testid="org-ask">{ts.org.ask}</p>
    {#each found as p (p.id)}
      <button class="ui-btn wide" type="button" {disabled} data-found={p.id} onclick={(e) => void start(e, p)}><ProviderMark of={p} />{fmt(ts.sso.with, { name: p.display_name })}</button>
    {/each}
  {/if}
</div>

<style>
  .org, .find { display: flex; flex-direction: column; gap: var(--sp-2); }
  .wide { width: 100%; justify-content: center; gap: 10px; }
  .line { display: flex; gap: var(--sp-2); }
  .line .ui-input { flex: 1; min-width: 0; }
  .hint { margin: 0; color: var(--ink-3); font-size: var(--text-xs); }
  .said { margin: 0; color: var(--ink-2); font-size: var(--text-sm); }
  .ask:focus { outline: none; box-shadow: 0 0 0 2px var(--ring); border-radius: 4px; }
</style>
