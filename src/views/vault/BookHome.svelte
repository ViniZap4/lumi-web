<script lang="ts">
  // The empty book: what sits behind the floating explorer when no note
  // is open (SPEC-PARTE2 §2, HOME2 2026-12-03 — no longer a destination:
  // the recents live in Início, Esc goes back there).
  import { vaults } from '../../lib/vaults.svelte.ts';
  import { notes } from '../../lib/notes.svelte.ts';
  import { books } from '../../lib/books.svelte.ts';
  import { uiState } from '../../lib/uistate.svelte.ts';
  import { stateLabel as syncStateLabel, pendingLabel } from '../../lib/bookstatus.ts';
  import tc from '../../lib/i18n/catalog/common.ts';
  import { plural } from '../../lib/i18n/core.svelte.ts';
  import SyncDot from '../../components/SyncDot.svelte';
  import NoteIcon from '../../components/NoteIcon.svelte';
  import { kinds } from '../../lib/kind-index.svelte.ts';
  import QuietBackdrop from '../../components/QuietBackdrop.svelte';
  import WaysOut, { type Way } from '../../components/WaysOut.svelte';
  import { useWorkspace } from './context.ts';
  import t from '../../lib/i18n/catalog/shell.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';

  const ws = useWorkspace();
  const ex = ws.explorer;
  const ways: Way[] = [
    { keys: '-', label: t.bookHome.explorer, run: () => ex.open(), testid: 'home-explore' },
    { keys: 'Esc', label: t.bookHome.home, run: () => books.openHome(), testid: 'home-back' },
    { keys: 'gb', label: t.bookHome.books, run: () => ex.openBooks() },
    { keys: '␣', label: t.bookHome.commands, run: () => (ws.cmd.paletteMode = 'all') },
    { keys: '?', label: t.bookHome.keys, run: () => (uiState.helpOpen = true) },
  ];

  const name = $derived(books.active?.name ?? vaults.selected?.name ?? t.bookHome.book);
  const loading = $derived(notes.loadingList && notes.list.length === 0);
  const emptyBook = $derived(!notes.loadingList && notes.list.length === 0);
  // Restricted folders this user can see (SPEC-ENTERPRISE §8.9): a quiet count with the lock.
  const restricted = $derived(kinds.book(vaults.selectedID).restricted?.length ?? 0);
  // Sync state, lower case as on Início ("atualizado", "offline").
  const stateLabel = $derived.by(() => {
    const st = ws.activeStatus;
    if (!st) return '';
    const l = syncStateLabel(st.state) ?? '';
    const p = pendingLabel();
    return (st.pending && st.state !== 'up_to_date' ? `${l} · ${p}` : st.pending ? p : l).toLowerCase();
  });
</script>

<QuietBackdrop bind:host={ws.homeEl} label={fmt(t.bookHome.aria, { name: vaults.selected?.name ?? t.bookHome.book })} testid="book-home">
    <h1 class="q-name">{name}</h1>
    <p class="q-book">
      {#if ws.activeStatus}<SyncDot state={ws.activeStatus.state} pending={ws.activeStatus.pending} vaultID={vaults.selectedID ?? undefined} />{/if}
      {#if stateLabel}<span data-testid="home-state">{stateLabel}</span>{/if}
      {#if loading}
        {#if stateLabel}<span class="q-sep" aria-hidden="true">·</span>{/if}
        <span class="q-loading" data-testid="home-count">{t.bookHome.loading}</span>
      {:else if !emptyBook}
        {#if stateLabel}<span class="q-sep" aria-hidden="true">·</span>{/if}
        <span data-testid="home-count">{plural(tc.count.notes, notes.list.length)}</span>
      {/if}
      {#if restricted}
        <span class="q-sep" aria-hidden="true">·</span>
        <span class="q-lock" data-testid="home-restricted"><NoteIcon kind="folder.lock" tone="warning" size={12} />{plural(t.bookHome.restricted, restricted)}</span>
      {/if}
    </p>
    {#if emptyBook}
      <p class="q-empty">
        <button type="button" class="q-key" onclick={ex.beginCreate} data-testid="home-create">{t.bookHome.empty} <kbd>a</kbd> {t.bookHome.emptyCreate}</button>
      </p>
    {/if}
  <WaysOut items={ways} label={t.bookHome.ways} />
</QuietBackdrop>

<style>
  .q-book { display: flex; align-items: center; flex-wrap: wrap; gap: var(--sp-2); margin: 0; font-family: var(--font-mono); font-size: var(--text-sm); color: var(--ink-3); }
  .q-sep { opacity: 0.5; }
  .q-lock { display: inline-flex; align-items: center; gap: 4px; }
  .q-loading { animation: q-breathe 1.6s var(--ease-breath) infinite; }
  @keyframes q-breathe { 50% { opacity: 0.45; } }
  .q-empty { margin: 0; font-size: var(--text-sm); }
  .q-empty .q-key { font-size: var(--text-sm); color: var(--ink-3); }
  .q-key { display: inline-flex; align-items: center; gap: 6px; padding: 2px 4px; margin-left: -4px; border: 0; border-radius: var(--radius-sm); background: none; color: var(--ink-3); font: inherit; font-family: var(--font-mono); font-size: var(--text-xs); cursor: pointer; }
  .q-key:hover { color: var(--color-text); background: var(--tint-hover); }
  .q-key:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 1px; }
  @media (max-width: 720px) { .q-key kbd { display: none; } }
</style>
