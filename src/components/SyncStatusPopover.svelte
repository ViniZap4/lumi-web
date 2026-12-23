<script lang="ts">
  // Toolbar sync indicator + details popover (SPEC-LIVROS §4.3, web).
  // The indicator is in the shell; the details (SyncStatusPanel) load on
  // first open (or on hover / focus), keeping them out of shell.js.
  import { tick } from 'svelte';
  import { books } from '../lib/books.svelte.ts';
  import { sync } from '../lib/sync.svelte.ts';
  import t from '../lib/i18n/catalog/sync.ts';
  import SyncDot from './SyncDot.svelte';
  import { lazyComponent } from '../views/vault/lazy.svelte.ts';

  const Panel = lazyComponent(() => import('./SyncStatusPanel.svelte'));

  /** Who may manage the book (the panel imports it, so it comes with it). */
  const loadMembers = () => import('../lib/vaultmembers.svelte.ts');

  let open = $state(false);
  let rootEl = $state<HTMLElement | null>(null);
  let triggerEl = $state<HTMLButtonElement | null>(null);

  const book = $derived(books.active);
  const status = $derived(book ? sync.statusOf(book) : null);

  const warm = (): void => void Panel.preload().catch(() => {});

  async function toggle(): Promise<void> {
    if (open) {
      open = false;
      return;
    }
    // The details chunk first (already there after a hover); a failed
    // load (offline, deploy in between) leaves the popover closed.
    try {
      await Panel.preload();
    } catch {
      return;
    }
    const id = book?.vault_id;
    if (id) void loadMembers().then((m) => m.vaultMembers.openVault(id), () => {});
    open = true;
  }

  /** Close and hand focus back to the indicator. */
  function close(): void {
    open = false;
    void tick().then(() => triggerEl?.focus());
  }

  /** Click outside closes (without stealing focus from the target). */
  function onDocPointer(e: PointerEvent): void {
    if (!open) return;
    const t = e.target as Node | null;
    if (t && rootEl?.contains(t)) return;
    open = false;
  }
  $effect(() => {
    if (!open) return;
    document.addEventListener('pointerdown', onDocPointer, true);
    return () => document.removeEventListener('pointerdown', onDocPointer, true);
  });
</script>

{#if book && status}
  <div class="sync-status" bind:this={rootEl}>
    <button
      type="button"
      class="indicator"
      aria-haspopup="dialog"
      aria-expanded={open}
      data-testid="sync-indicator"
      aria-controls="sync-status-panel"
      title={t.popover.title}
      bind:this={triggerEl}
      onpointerenter={warm}
      onfocus={warm}
      onkeydown={(e) => { if (e.key === 'ArrowDown' && !open) { e.preventDefault(); void toggle(); } }}
      onclick={() => void toggle()}
    >
      <SyncDot state={status.state} pending={status.pending} vaultID={book?.vault_id ?? null} label />
    </button>
    {#if open && Panel.current}
      <Panel.current {book} {status} onclose={close} ondismiss={() => (open = false)} />
    {/if}
  </div>
{/if}

<style>
  .sync-status {
    position: relative;
    display: inline-flex;
  }
  @media (max-width: 640px) {
    .sync-status { position: static; }
  }
  .indicator {
    background: transparent;
    border: none;
    cursor: pointer;
    padding: 0.1rem 0.25rem;
    font-family: inherit;
    border-radius: 4px;
  }
  .indicator:hover,
  .indicator:focus-visible {
    background: var(--color-selected-bg, var(--color-overlay-bg));
  }
</style>
