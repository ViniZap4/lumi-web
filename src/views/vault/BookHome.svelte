<script lang="ts">
  // The empty book: what sits behind the floating explorer when no note
  // is open (SPEC-PARTE2 §2, HOME2 2026-12-03 — no longer a destination:
  // the recents live in Início, Esc goes back there).
  import { vaults } from '../../lib/vaults.svelte.ts';
  import { notes } from '../../lib/notes.svelte.ts';
  import { books } from '../../lib/books.svelte.ts';
  import { uiState } from '../../lib/uistate.svelte.ts';
  import { motionAllowed } from '../../lib/motion.ts';
  import { stateLabel as syncStateLabel, pendingLabel } from '../../lib/bookstatus.ts';
  import tc from '../../lib/i18n/catalog/common.ts';
  import { plural } from '../../lib/i18n/core.svelte.ts';
  import SyncDot from '../../components/SyncDot.svelte';
  import { useWorkspace } from './context.ts';
  import t from '../../lib/i18n/catalog/shell.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';

  const ws = useWorkspace();
  const ex = ws.explorer;

  const name = $derived(books.active?.name ?? vaults.selected?.name ?? t.bookHome.book);
  const loading = $derived(notes.loadingList && notes.list.length === 0);
  const emptyBook = $derived(!notes.loadingList && notes.list.length === 0);
  // Sync state, lower case as on Início ("atualizado", "offline").
  const stateLabel = $derived.by(() => {
    const st = ws.activeStatus;
    if (!st) return '';
    const l = syncStateLabel(st.state) ?? '';
    const p = pendingLabel();
    return (st.pending && st.state !== 'up_to_date' ? `${l} · ${p}` : st.pending ? p : l).toLowerCase();
  });

  // Home (motion v2): the ambient light leans away from the pointer.
  let ambientEl = $state<HTMLElement | null>(null);
  $effect(() => {
    const amb = ambientEl;
    const host = ws.homeEl;
    if (!amb || !host || !motionAllowed()) return;
    let raf = 0;
    let px = 0;
    let py = 0;
    const move = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const r = host.getBoundingClientRect();
      px = ((e.clientX - r.left) / Math.max(1, r.width)) * 2 - 1;
      py = ((e.clientY - r.top) / Math.max(1, r.height)) * 2 - 1;
      if (!raf) raf = requestAnimationFrame(() => {
        raf = 0;
        amb.style.setProperty('--px', px.toFixed(3));
        amb.style.setProperty('--py', py.toFixed(3));
      });
    };
    host.addEventListener('pointermove', move, { passive: true });
    return () => {
      host.removeEventListener('pointermove', move);
      if (raf) cancelAnimationFrame(raf);
    };
  });
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<section class="stage home" bind:this={ws.homeEl} tabindex="-1" aria-label={fmt(t.bookHome.aria, { name: vaults.selected?.name ?? t.bookHome.book })} data-testid="book-home">
  <!-- Ambient light: two slow, soft blooms of the theme's colours
       (CSS only, transform-animated, paused when the tab is hidden,
       absent under Reduce Motion). Calm: a full cycle is ~48 s. -->
  <div class="ambient" aria-hidden="true" bind:this={ambientEl}><span class="bloom a"></span><span class="bloom b"></span><span class="bloom c"></span><span class="grain"></span></div>
  <!-- The quiet backdrop (HOME2, owner 2026-12-03): never blank. The
       book's name over its light, sync state · note count, an empty
       book says so, and the ways out (each a button). The explorer
       normally floats over it; this is what stays when Esc closes it.
       Lines rise in staggered; static under Reduce Motion. -->
  <div class="quiet">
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
    </p>
    {#if emptyBook}
      <p class="q-empty">
        <button type="button" class="q-key" onclick={ex.beginCreate} data-testid="home-create">{t.bookHome.empty} <kbd>a</kbd> {t.bookHome.emptyCreate}</button>
      </p>
    {/if}
    <p class="q-keys" aria-label={t.bookHome.ways}>
      <button type="button" class="q-key" onclick={() => ex.open()} data-testid="home-explore"><kbd>-</kbd> {t.bookHome.explorer}</button>
      <button type="button" class="q-key" onclick={() => books.openHome()} data-testid="home-back"><kbd>Esc</kbd> {t.bookHome.home}</button>
      <button type="button" class="q-key" onclick={ex.openBooks}><kbd>gb</kbd> {t.bookHome.books}</button>
      <button type="button" class="q-key" onclick={() => (ws.cmd.paletteMode = 'all')}><kbd>␣</kbd> {t.bookHome.commands}</button>
      <button type="button" class="q-key" onclick={() => (uiState.helpOpen = true)}><kbd>?</kbd> {t.bookHome.keys}</button>
    </p>
  </div>
</section>

<style>
  .stage { position: relative; flex: 1; min-height: 0; min-width: 0; }
  .home { position: relative; isolation: isolate; overflow-y: auto; outline: none; display: flex; justify-content: center; align-items: center; }
  /* Ambient light: two blooms of the theme's own colours drifting on a
     48 s cycle. Transform-only (compositor), large soft gradients (no
     blur filter), paused while the tab is hidden; none under Reduce
     Motion (the static light stays — calm, not empty). */
  .ambient { position: absolute; inset: 0; z-index: -1; overflow: hidden; pointer-events: none; contain: strict; }
  .bloom { position: absolute; border-radius: 50%; will-change: transform; transition: translate 900ms var(--spring-soft); }
  /* Parallax (motion v2): the light leans away from the pointer, each
     bloom by its own depth (--px/--py ∈ [-1, 1], one write per frame). */
  .bloom.a { translate: calc(var(--px, 0) * -46px) calc(var(--py, 0) * -34px); }
  .bloom.b { translate: calc(var(--px, 0) * 30px) calc(var(--py, 0) * 24px); }
  .bloom.c {
    width: 40vmax; height: 40vmax; left: 38%; top: 18%;
    background: radial-gradient(closest-side, color-mix(in oklch, var(--color-accent) 10%, transparent), transparent);
    translate: calc(var(--px, 0) * -70px) calc(var(--py, 0) * -50px);
    animation: ambient-drift-b calc(var(--dur-ambient) * 0.8) var(--ease-breath) infinite alternate-reverse;
  }
  .bloom.a {
    width: 78vmax; height: 78vmax; left: -22vmax; top: -38vmax;
    background: radial-gradient(closest-side, color-mix(in oklch, var(--color-primary) 24%, transparent), color-mix(in oklch, var(--color-primary) 7%, transparent) 55%, transparent);
    animation: ambient-drift-a var(--dur-ambient) var(--ease-breath) infinite alternate;
  }
  .bloom.b {
    width: 64vmax; height: 64vmax; right: -24vmax; bottom: -34vmax;
    background: radial-gradient(closest-side, color-mix(in oklch, var(--color-secondary) 20%, transparent), color-mix(in oklch, var(--color-accent) 6%, transparent) 60%, transparent);
    animation: ambient-drift-b calc(var(--dur-ambient) * 1.27) var(--ease-breath) infinite alternate;
  }
  :global(:root[data-theme='light']) .bloom.a { opacity: 0.8; }
  /* A whisper of grain keeps big gradients from banding. */
  .grain {
    position: absolute;
    inset: 0;
    opacity: 0.035;
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='140' height='140'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
    mix-blend-mode: overlay;
  }
  .quiet {
    align-self: center;
    width: 100%;
    max-width: 760px;
    display: flex; flex-direction: column; gap: var(--sp-3);
    padding: var(--sp-6) clamp(var(--sp-4), 6vw, 56px) var(--sp-7, 48px);
  }
  /* Staggered rise, one line after the other (DESIGN-LANGUAGE gentle
     spring, ≤ 200 ms of stagger); the global Reduce Motion rule turns
     the animation off, so every line simply stands there. */
  .quiet > * { animation: quiet-in var(--spring-gentle-ms) var(--spring-gentle) both; }
  .quiet > :nth-child(2) { animation-delay: 40ms; }
  .quiet > :nth-child(3) { animation-delay: 60ms; }
  .quiet > :nth-child(4) { animation-delay: 80ms; }
  @keyframes quiet-in { from { opacity: 0; transform: translateY(10px); } }
  .q-name {
    margin: 0;
    font-size: clamp(2rem, 5vw, 3.25rem);
    font-weight: 700;
    letter-spacing: -0.02em;
    line-height: 1.1;
    overflow-wrap: anywhere;
    color: var(--ink-1, var(--color-text));
    background: linear-gradient(90deg, var(--ink-1, var(--color-text)), var(--color-accent));
    -webkit-background-clip: text;
    background-clip: text;
    -webkit-text-fill-color: transparent;
  }
  .q-book { display: flex; align-items: center; flex-wrap: wrap; gap: var(--sp-2); margin: 0; font-family: var(--font-mono); font-size: var(--text-sm); color: var(--ink-3); }
  .q-sep { opacity: 0.5; }
  .q-loading { animation: q-breathe 1.6s var(--ease-breath) infinite; }
  @keyframes q-breathe { 50% { opacity: 0.45; } }
  .q-empty { margin: 0; font-size: var(--text-sm); }
  .q-empty .q-key { font-size: var(--text-sm); color: var(--ink-3); }
  .q-keys { display: flex; flex-wrap: wrap; gap: var(--sp-1) var(--sp-4); margin: var(--sp-2) 0 0; }
  .q-key { display: inline-flex; align-items: center; gap: 6px; padding: 2px 4px; margin-left: -4px; border: 0; border-radius: var(--radius-sm); background: none; color: var(--ink-3); font: inherit; font-family: var(--font-mono); font-size: var(--text-xs); cursor: pointer; }
  .q-key:hover { color: var(--color-text); background: var(--tint-hover); }
  .q-key:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 1px; }

  @media (max-width: 720px) {
    .q-key kbd { display: none; }
  }
</style>
