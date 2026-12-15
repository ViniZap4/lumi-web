<script lang="ts">
  // One dense book row (owner 2026-12-03, the per-book home's recent
  // list style): icon · name · state badge · notes · last opened, the
  // metadata right-aligned in monospace, `g<n>` when it has a number.
  // Content only: the caller's row element owns focus, cursor and clicks.
  import type { Book } from '../../lib/books-model.ts';
  import { stateLabel } from '../../lib/bookstatus.ts';
  import { relTime } from '../../lib/reltime.ts';
  import { fmt, plural } from '../../lib/i18n/core.svelte.ts';
  import tc from '../../lib/i18n/catalog/common.ts';
  import t from '../../lib/i18n/catalog/books.ts';
  import SyncDot from '../SyncDot.svelte';
  import NoteIcon from '../NoteIcon.svelte';
  import { bookIconId } from '../../lib/icons.ts';
  import { books } from '../../lib/books.svelte.ts';
  import { noteCount, statusOf } from '../explorer/fx-books.ts';
  import { rowWord, viaText } from '../../lib/book-access.ts';
  import ReadOnlySeal from './ReadOnlySeal.svelte';

  interface Props {
    book: Book;
    /** g1–g9 number (selector order), if any. */
    n?: number | null;
    /** The book open on this device. */
    active?: boolean;
    now?: number;
    /** Touch-sized (the explorer's narrow sheet). */
    tall?: boolean;
  }
  const { book, n = null, active = false, now = Date.now(), tall = false }: Props = $props();

  const st = $derived(statusOf(book));
  const cnt = $derived(noteCount(book));
  /** Only states worth a word: up to date is the calm default. */
  const quiet = $derived(st.state === 'up_to_date' && !st.pending);
  /** The access word when it is not full access (SPEC-PARTE2 §2.2). */
  const word = $derived(rowWord(books.accessOf(book.vault_id)));
  /** "via grupo engenharia" (SPEC-ENTERPRISE §6.6), only with an organization. */
  const via = $derived(viaText(books.info[book.vault_id]?.access?.via, t.access.via));
</script>

<span class="br" class:tall class:active>
  <span class="br-ic"><NoteIcon kind={bookIconId({ server_url: book.server_url, mirror: books.isMirror(book.vault_id) })} size={15} /></span>
  <span class="br-name">{book.name}</span>
  <ReadOnlySeal vaultID={book.vault_id} />
  {#if active}<span class="br-badge open">{t.open}</span>{/if}
  {#if !quiet}<span class="br-badge state" data-state={st.state}><SyncDot state={st.state} pending={st.pending} vaultID={book.vault_id} />{stateLabel(st.state).toLowerCase()}</span>{/if}
  {#if word}<span class="br-access" data-testid="book-access" title={via ? fmt(t.access.viaTitle, { level: t.access[word], via }) : undefined}>{t.access[word]}</span>{/if}
  <span class="br-meta">{cnt != null ? plural(tc.count.notes, cnt) : ''}</span>
  <span class="br-when">{book.last_opened_at ? relTime(book.last_opened_at, now) : '—'}</span>
  <kbd class="br-kbd" class:none={!(n != null && n > 0 && n <= 9)} aria-hidden="true">{n != null && n > 0 && n <= 9 ? `g${n}` : ''}</kbd>
</span>

<style>
  .br { flex: 1; min-width: 0; display: flex; align-items: center; gap: var(--sp-3); min-height: 30px; }
  .br.tall { min-height: 44px; }
  .br-ic { flex: none; display: grid; place-items: center; color: var(--ink-4); transition: color var(--dur-tap) var(--ease); }
  .br-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--font-mono); font-size: var(--text-md); letter-spacing: -0.01em; color: var(--color-text); }
  .br.active .br-name { color: var(--accent-ink); }
  .br-badge { flex: none; display: inline-flex; align-items: center; gap: 5px; padding: 0 7px; border-radius: var(--radius-pill); font-family: var(--font-mono); font-size: var(--text-2xs); white-space: nowrap; }
  .br-badge.open { color: var(--accent-ink); background: var(--accent-wash); box-shadow: inset 0 0 0 1px var(--accent-soft); }
  .br-badge.state { color: var(--ink-3); box-shadow: inset 0 0 0 1px var(--hairline); }
  .br-access { flex: none; font-family: var(--font-mono); font-size: var(--text-xs); color: var(--ink-3); white-space: nowrap; }
  .br-meta, .br-when { flex: none; font-family: var(--font-mono); font-size: var(--text-xs); color: var(--ink-3); text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .br-meta { min-width: 7ch; }
  .br-when { min-width: 9ch; }
  .br-kbd { flex: none; min-width: 24px; text-align: center; opacity: 0.6; }
  .br-kbd.none { visibility: hidden; }
  @media (max-width: 560px) {
    .br-meta, .br-kbd { display: none; }
  }
</style>
