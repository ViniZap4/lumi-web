<script lang="ts">
  // The focused book, large (owner 2026-12-03: the per-book home's look,
  // kept as the left column of the books level and of Início → Livros):
  // name, sync state · note count, account, the book's recent notes on
  // this device and, optionally, a few key hints. Presentational; the
  // caller decides which book is focused.
  import type { Book } from '../../lib/books-model.ts';
  import type { RecentRow } from '../../lib/home/recents.ts';
  import { serverLabel } from '../../lib/serverurl.ts';
  import { plural } from '../../lib/i18n/core.svelte.ts';
  import tc from '../../lib/i18n/catalog/common.ts';
  import t from '../../lib/i18n/catalog/books.ts';
  import { relTime } from '../../lib/reltime.ts';
  import SyncDot from '../SyncDot.svelte';
  import NoteIcon from '../NoteIcon.svelte';
  import { noteCount, statusOf } from '../explorer/fx-books.ts';

  interface Props {
    book: Book;
    /** This book's recent notes (newest first; a few are shown). */
    recents?: readonly RecentRow[];
    /** Key hints under the facts: [keys, label]. */
    hints?: ReadonlyArray<readonly [string, string]>;
    /** A recent note was clicked. */
    onrecent?: (r: RecentRow) => void;
    now?: number;
    /** Smaller title (the explorer panel). */
    compact?: boolean;
  }
  const { book, recents = [], hints = [], onrecent, now = Date.now(), compact = false }: Props = $props();

  const st = $derived(statusOf(book));
  const cnt = $derived(noteCount(book));
  const shown = $derived(recents.slice(0, 5));
</script>

{#key book.id}
  <div class="bf" class:compact data-testid="book-focus">
    <h2 class="bf-title">{book.name}</h2>
    <p class="bf-meta">
      <SyncDot state={st.state} pending={st.pending} label vaultID={book.vault_id} />
      {#if cnt != null}<span class="bf-sep" aria-hidden="true">·</span><span>{plural(tc.count.notes, cnt)}</span>{/if}
    </p>
    <p class="bf-acct">{book.account}@{serverLabel(book.server_url)}</p>
    {#if shown.length > 0}
      <p class="bf-h">{t.recentInBook}</p>
      <ul class="bf-recents">
        {#each shown as r (r.note)}
          <li>
            <button type="button" class="bf-recent" tabindex="-1" onclick={() => onrecent?.(r)} disabled={!onrecent}>
              <NoteIcon kind={r.kind} size={13} />
              <span class="bf-recent-title">{r.title}</span>
              <span class="bf-recent-when">{relTime(r.at, now)}</span>
            </button>
          </li>
        {/each}
      </ul>
    {/if}
    {#if hints.length > 0}
      <ul class="bf-keys" aria-hidden="true">
        {#each hints as [k, label] (k)}<li><kbd>{k}</kbd><span>{label}</span></li>{/each}
      </ul>
    {/if}
  </div>
{/key}

<style>
  .bf { display: flex; flex-direction: column; min-width: 0; animation: bf-in var(--spring-gentle-ms) var(--spring-gentle) both; }
  @keyframes bf-in { from { opacity: 0; transform: translateY(8px); } }
  .bf-title {
    margin: 0;
    font-size: clamp(2rem, 4vw, var(--text-3xl));
    line-height: 1.06;
    letter-spacing: -0.035em;
    font-weight: 740;
    overflow-wrap: anywhere;
    text-wrap: balance;
    background: linear-gradient(180deg, color-mix(in oklch, var(--color-primary) 62%, var(--color-text)) 20%, var(--color-primary));
    -webkit-background-clip: text;
    background-clip: text;
    -webkit-text-fill-color: transparent;
  }
  .compact .bf-title { font-size: clamp(1.5rem, 2.6vw, var(--text-2xl, 1.9rem)); }
  .bf-meta { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; margin: var(--sp-3) 0 0; font-family: var(--font-mono); font-size: var(--text-sm); color: var(--ink-3); }
  .bf-sep { color: var(--ink-4); }
  .bf-acct { margin: var(--sp-2) 0 0; font-family: var(--font-mono); font-size: var(--text-xs); color: var(--ink-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .bf-h { margin: var(--sp-5) 0 var(--sp-1); font-family: var(--font-mono); font-size: var(--text-2xs); letter-spacing: var(--tracking-caps); text-transform: uppercase; color: var(--ink-4); }
  .bf-recents { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
  .bf-recent {
    width: 100%; display: flex; align-items: center; gap: var(--sp-2); padding: 4px 6px; margin-left: -6px;
    border: 0; border-radius: var(--radius-sm); background: none; color: var(--ink-2); font: inherit; font-size: var(--text-sm); text-align: left; cursor: pointer;
  }
  .bf-recent:disabled { cursor: default; }
  .bf-recent:not(:disabled):hover { background: var(--tint-hover); color: var(--color-text); }
  .bf-recent :global(.note-icon) { flex: none; color: var(--ink-4); }
  .bf-recent-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .bf-recent-when { flex: none; font-family: var(--font-mono); font-size: var(--text-2xs); color: var(--ink-4); font-variant-numeric: tabular-nums; }
  .bf-keys { list-style: none; margin: var(--sp-5) 0 0; padding: 0; display: flex; flex-direction: column; gap: 8px; font-family: var(--font-mono); font-size: var(--text-xs); color: var(--ink-4); }
  .bf-keys li { display: flex; align-items: center; gap: var(--sp-2); }
  .bf-keys kbd { min-width: 22px; text-align: center; }
  @media (max-width: 720px) {
    .bf-keys { display: none; }
  }
</style>
