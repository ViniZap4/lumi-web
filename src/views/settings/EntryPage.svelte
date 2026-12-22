<script lang="ts">
  // The page of an account, or of a book that is not open yet (LUMI-362,
  // SPEC-SETTINGS §2.1): who and where it is, then its actions as rows of
  // buttons. A book's own settings need the book open (vault-settings);
  // this says what opening them does. The screen owns the keyboard and
  // drives the rows through the exported functions.
  import { onMount } from 'svelte';
  import type { Account } from '../../lib/accounts.svelte.ts';
  import { books } from '../../lib/books.svelte.ts';
  import type { Book } from '../../lib/books-model.ts';
  import { serverLabel } from '../../lib/serverurl.ts';
  import { uiState } from '../../lib/uistate.svelte.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';
  import p from '../../lib/i18n/catalog/settingsEntry.ts';

  interface Props {
    account: Account | null;
    /** The book, when the entry is one; else the page is the account's. */
    book?: Book | null;
    /** The account key one is using now. */
    now: string | null;
    onbook: (b: Book) => void;
    onswitch: (key: string) => void;
    /** Take the keyboard when it shows. */
    autofocus?: boolean;
  }
  const { account, book = null, now, onbook, onswitch, autofocus = false }: Props = $props();
  const expired = $derived(account?.status === 'needs_login');
  const own = $derived(account && !book ? books.ordered.filter((b) => books.accountKeyOf(b) === account.key) : []);

  let root = $state<HTMLElement | null>(null);
  onMount(() => {
    if (autofocus) focusFirst();
  });
  const rows = (): HTMLElement[] => [...(root?.querySelectorAll<HTMLElement>('button') ?? [])];
  export function focusFirst(): void {
    (rows()[0] ?? root)?.focus();
  }
  export function move(n: number): void {
    const list = rows();
    if (!list.length) return;
    const at = list.indexOf(document.activeElement as HTMLElement);
    list[Math.max(0, Math.min(list.length - 1, at + n))]!.focus();
  }
  export function enter(): void {
    const el = document.activeElement as HTMLElement | null;
    if (el && rows().includes(el)) el.click();
    else focusFirst();
  }
</script>

{#snippet row(id: string, title: string, desc: string, go: () => void, right = '')}
  <button type="button" class="go" data-go={id} onclick={go}>
    <span class="txt"><b>{title}</b>{#if desc}<small>{desc}</small>{/if}</span>
    {#if right}<span class="right">{right}</span>{/if}
  </button>
{/snippet}

<div class="entry" bind:this={root} tabindex="-1" role="group" aria-labelledby="entry-title" data-testid="settings-entry">
  <h2 id="entry-title">{book ? book.name : account ? `@${account.username}` : ''}</h2>
  {#if book}
    <p class="who">{fmt(p.bookOf, { user: book.account, server: serverLabel(book.server_url) })}</p>
  {:else if account}
    <p class="who">{fmt(account.key === now ? p.accountNow : p.account, { name: account.display_name || account.username, server: serverLabel(account.server_url) })}</p>
  {/if}

  {#if account && expired}
    {@render row('signin', p.signIn, book ? p.signInBook : p.signInDesc, () => uiState.openSignIn(account.server_url, account.username))}
  {/if}
  {#if book && !expired}
    {@render row('book', p.openBook, p.openBookDesc, () => onbook(book))}
  {/if}
  {#if account && !book}
    {#if !expired && account.key !== now}{@render row('switch', p.switchTo, p.switchDesc, () => onswitch(account.key))}{/if}
    {@render row('signout', p.signOut, p.signOutDesc, () => (uiState.accountSwitcher = true))}
    <h3>{p.books}</h3>
    {#each own as b (b.id)}{@render row('book', b.name, '', () => onbook(b), books.info[b.vault_id]?.role ?? '')}{:else}<p class="who">{p.noBooks}</p>{/each}
  {/if}
</div>

<style>
  .entry { flex: 1; min-height: 0; overflow-y: auto; outline: none; width: 100%; max-width: 780px; padding: var(--sp-6) var(--sp-5) 20vh; }
  h2 { margin: 0; font-size: var(--text-xl, 20px); font-weight: 650; letter-spacing: -0.01em; color: var(--color-text); overflow-wrap: anywhere; }
  h3 { margin: var(--sp-6) 0 var(--sp-1); font-size: var(--text-md); font-weight: 600; color: var(--color-text); }
  .who { margin: var(--sp-1) 0 var(--sp-4); font-size: var(--text-sm); line-height: 1.55; color: var(--ink-3); }
  .go {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--sp-4);
    width: calc(100% + 2 * var(--sp-2));
    min-height: 44px;
    margin: 0 calc(var(--sp-2) * -1);
    padding: var(--sp-2);
    border: none;
    border-bottom: 1px solid var(--hairline);
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--color-text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .go:hover { background: var(--tint-hover); }
  .go:focus { outline: none; background: var(--tint-hover); box-shadow: inset 2px 0 0 var(--color-primary); }
  .txt { min-width: 0; display: flex; flex-direction: column; gap: 3px; }
  .txt b { font-size: var(--text-md); font-weight: 500; overflow: hidden; text-overflow: ellipsis; }
  .txt small { font-size: var(--text-xs); line-height: 1.5; color: var(--ink-3); }
  .right { flex: none; font-size: var(--text-sm); color: var(--ink-3); }
  @media (max-width: 720px) { .entry { padding: var(--sp-4) var(--sp-4) 20vh; } }
</style>
