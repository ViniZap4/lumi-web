<script lang="ts">
  // The read-only seal (SPEC-PARTE2 §2.2, LUMI-165): one lock glyph in
  // the ink-3 tone, the same component on the Início row, the book chip,
  // a cross-book pane's header and the explorer's root crumb. Shown only
  // when the account cannot write the book (read, comments, mirror).
  import { books } from '../../lib/books.svelte.ts';
  import { readOnlyBook, sealed, viaText } from '../../lib/book-access.ts';
  import { serverLabel } from '../../lib/serverurl.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';
  import t from '../../lib/i18n/catalog/books.ts';

  interface Props {
    vaultID: string | null | undefined;
    size?: number;
  }
  const { vaultID, size = 11 }: Props = $props();
  const level = $derived(vaultID ? books.accessOf(vaultID) : null);
  const label = $derived.by(() => {
    if (level !== 'mirror' || !vaultID) {
      // SPEC-ENTERPRISE §5.5: the book-wide flag and where access comes
      // from ("via grupo …"), when the server sends them.
      const a = vaultID ? books.info[vaultID]?.access : null;
      const base = readOnlyBook(a?.ceilings) ? t.access.sealBook : t.access.seal;
      const via = viaText(a?.via, t.access.via);
      return via ? `${base} · ${via}` : base;
    }
    const home = books.info[vaultID]?.federation?.home_url;
    return fmt(t.access.sealMirror, { home: home ? serverLabel(home) : '…' });
  });
</script>

{#if sealed(level)}
  <span class="ro-seal" role="img" aria-label={label} title={label} data-testid="read-only-seal">
    <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true"><rect x="3.5" y="7" width="9" height="6.5" rx="1.5" fill="currentColor" opacity=".9"/><path d="M5.5 7V5.25a2.5 2.5 0 0 1 5 0V7" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>
  </span>
{/if}

<style>
  .ro-seal { flex: none; display: inline-grid; place-items: center; color: var(--ink-3); line-height: 0; }
</style>
