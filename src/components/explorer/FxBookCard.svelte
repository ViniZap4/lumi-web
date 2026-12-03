<script lang="ts">
  // The explorer's books level, left column: the book under the cursor
  // large (BookFocus: state, notes, account, its recent notes on this
  // device), or the account on the accounts layer.
  import { books } from '../../lib/books.svelte.ts';
  import { serverLabel } from '../../lib/serverurl.ts';
  import { type AccountGroup } from '../../lib/books-nav.ts';
  import { loadRecentRows } from '../../lib/home/recents-live.ts';
  import { recentsOfBook } from '../../lib/home/recents.ts';
  import BookFocus from '../books/BookFocus.svelte';
  import LvIcon from './LvIcon.svelte';
  import { accountOf } from './fx-books.ts';

  type Group = AccountGroup;
  const { book, account }: { book: Group['books'][number] | null; account: Group | null } = $props();

  // Local storage only; read once per opening of the books level.
  const rows = loadRecentRows();
  const hintsOpen: ReadonlyArray<readonly [string, string]> = [['⏎ l', 'voltar às notas'], ['/', 'filtrar'], ['Esc', 'fechar']];
  const hintsOther: ReadonlyArray<readonly [string, string]> = [['⏎ l', 'abrir este livro'], ['/', 'filtrar'], ['Esc', 'fechar']];
</script>

{#if book}
  <div class="fx-focus">
    <BookFocus {book} compact recents={recentsOfBook(rows, book.vault_id, books.accountKeyOf(book), 5)} hints={book.id === books.activeID ? hintsOpen : hintsOther} />
  </div>
{:else if account}
  {@const acct = accountOf(account.key)}
  <div class="fx-note">
    <div class="fx-note-head">
      <span class="fx-note-title">{account.account}</span>
      <span class="fx-note-meta">{serverLabel(account.server_url)} · {acct?.status === 'needs_login' ? 'precisa entrar' : 'conectado'}</span>
    </div>
    <ul class="fx-mini">{#each account.books as b (b.id)}<li><LvIcon kind="book" px={11} /> {b.name}</li>{/each}</ul>
    <p class="fx-bookline dim">⏎ ou l mostra os livros desta conta</p>
  </div>
{/if}

<style>
  .fx-focus { padding: var(--sp-6) var(--sp-5); }
  .fx-note { padding: var(--sp-5) var(--sp-5) var(--sp-6); animation: resolve-in var(--spring-gentle-ms) var(--spring-gentle) both; }
  .fx-note-head { display: flex; flex-direction: column; gap: 3px; padding-bottom: var(--sp-3); margin-bottom: var(--sp-4); border-bottom: 1px solid var(--hairline-soft); }
  .fx-note-title { font-weight: 700; font-size: var(--text-xl); letter-spacing: var(--tracking-tight); line-height: 1.2; }
  .fx-note-meta { font-family: var(--font-mono); font-size: var(--text-2xs); color: var(--ink-3); }
  .fx-bookline { margin: 0 0 var(--sp-2); font-size: var(--text-sm); }
  .fx-bookline.dim { color: var(--ink-3); font-size: var(--text-xs); }
  .fx-mini { margin: 0; padding-left: 1.1em; font-size: var(--text-sm); color: var(--ink-3); }
  .fx-mini li { list-style: none; display: flex; align-items: center; gap: 6px; margin-left: -1.1em; }
</style>
