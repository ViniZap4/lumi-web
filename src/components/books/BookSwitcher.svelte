<script lang="ts">
  // The book switcher (SPEC-PARTE2 §2, owner 2026-12-04): a dropdown
  // anchored under the book chip, a top sheet on narrow screens. A
  // filter on top (focused, empty), the books grouped under account
  // headers, then "Novo livro" / "Ligar livro de um servidor" / "Contas
  // e servidores". Keys: lib/book-switcher.ts. Lazy (its own chunk).
  import { onMount, onDestroy, tick } from 'svelte';
  import { books } from '../../lib/books.svelte.ts';
  import { captureFocus } from '../../lib/list-keys.ts';
  import { plural, fmt } from '../../lib/i18n/core.svelte.ts';
  import tc from '../../lib/i18n/catalog/common.ts';
  import t from '../../lib/i18n/catalog/books.ts';
  import { selectorOrder, type Book } from '../../lib/books-model.ts';
  import { switcherModel, groupLabel, rowOf, clampRow, SwitcherKeys, type SwitcherActionId, type SwitcherCmd } from '../../lib/book-switcher.ts';
  import type { ShellAction } from '../../lib/shell-keymap.ts';
  import BookRowContent from './BookRowContent.svelte';
  import LvIcon from '../explorer/LvIcon.svelte';
  import { lazyComponent as lazyHints } from '../../views/vault/lazy.svelte.ts';
  const HintOverlay = lazyHints(() => import('../HintOverlay.svelte'));

  interface Props {
    /** The chip it hangs from (null: top left of the window). */
    anchor?: HTMLElement | null;
    /** Force the top sheet (tests); else it follows ≤720px. */
    narrow?: boolean;
    onclose: () => void;
    /** Open book `id` (following "Ao abrir um livro"). */
    onbook: (id: string) => void;
    /** `o`: the book's last note in a cross-book pane. */
    onsplit?: (book: Book) => void;
    onaction: (id: SwitcherActionId) => void;
    /** Palette / help / settings typed in the list. */
    onapp?: (a: ShellAction) => void;
  }
  const { anchor = null, narrow: narrowProp, onclose, onbook, onsplit, onaction, onapp }: Props = $props();

  let query = $state('');
  let inInput = $state(true);
  let hintsOpen = $state(false);
  let hintsSplit = $state(false);
  let pending = $state<string | null>(null);
  let mqNarrow = $state(false);
  let pos = $state<{ left: number; top: number } | null>(null);
  let panelEl = $state<HTMLElement | null>(null);
  let inputEl = $state<HTMLInputElement | null>(null);
  let listEl = $state<HTMLElement | null>(null);

  const sheet = $derived(narrowProp ?? mqNarrow);
  const model = $derived(switcherModel(books.list, query));
  let cursor = $state(rowOf(switcherModel(books.list, ''), books.activeID));
  const cur = $derived(model.rows[clampRow(cursor, model.rows.length)] ?? null);
  const now = Date.now();
  const keys = new SwitcherKeys();
  const restoreFocus = captureFocus();

  function place(): void {
    const r = anchor?.getBoundingClientRect();
    pos = r ? { left: Math.max(8, Math.round(r.left)), top: Math.round(r.bottom + 6) } : { left: 8, top: 44 };
  }

  onMount(() => {
    let mq: MediaQueryList | null = null;
    const onmq = () => (mqNarrow = !!mq?.matches);
    try {
      mq = window.matchMedia('(max-width: 720px)');
      onmq();
      mq.addEventListener?.('change', onmq);
    } catch {
      /* jsdom */
    }
    place();
    window.addEventListener('resize', place);
    inputEl?.focus({ preventScroll: true });
    return () => {
      mq?.removeEventListener?.('change', onmq);
      window.removeEventListener('resize', place);
    };
  });
  onDestroy(restoreFocus);

  // The cursor row stays in view.
  $effect(() => {
    const i = cursor;
    void model;
    void tick().then(() => listEl?.querySelector<HTMLElement>(`[data-row="${i}"]`)?.scrollIntoView?.({ block: 'nearest' }));
  });

  function setQuery(q: string): void {
    query = q;
    const m = switcherModel(books.list, q);
    // Typing puts the cursor on the first match; clearing, on the open book.
    cursor = q.trim() ? 0 : rowOf(m, books.activeID);
  }

  function activate(i: number): void {
    const r = model.rows[i];
    if (!r) return;
    if (r.kind === 'action') return onaction(r.id);
    if (r.book.id === books.activeID) return onclose();
    onbook(r.book.id);
  }

  async function focusInput(): Promise<void> {
    inInput = true;
    await tick();
    inputEl?.focus();
  }

  async function focusList(): Promise<void> {
    inInput = false;
    await tick();
    listEl?.focus({ preventScroll: true });
  }

  function step(order: Book[], dir: 1 | -1): void {
    if (!order.length) return;
    const i = order.findIndex((b) => b.id === books.activeID);
    const b = order[(Math.max(0, i) + dir + order.length) % order.length];
    if (b.id !== books.activeID) onbook(b.id);
  }

  function run(c: SwitcherCmd): void {
    const len = model.rows.length;
    switch (c.kind) {
      case 'move': cursor = clampRow(cursor + c.n, len); return;
      case 'top': cursor = 0; return;
      case 'bottom': cursor = Math.max(0, model.bookCount - 1); return;
      case 'open': return activate(clampRow(cursor, len));
      case 'split':
        if (cur?.kind === 'book') onsplit?.(cur.book);
        return;
      case 'close': return onclose();
      case 'clear': setQuery(''); return;
      case 'leave': void focusList(); return;
      case 'focusFilter': void focusInput(); return;
      case 'type':
        setQuery(query + c.text);
        void focusInput();
        return;
      case 'book': {
        const b = selectorOrder(books.list)[c.n - 1];
        if (b) (b.id === books.activeID ? onclose() : onbook(b.id));
        return;
      }
      case 'prevBook': return step(selectorOrder(books.list), -1);
      case 'nextBook': return step(selectorOrder(books.list), 1);
      case 'hints': hintsSplit = !!c.split; hintsOpen = true; return;
      case 'new': return onaction('new');
      case 'app': return onapp?.(c.a);
    }
  }

  function onkey(e: KeyboardEvent): void {
    // Buttons keep Enter / Space.
    const t = e.target as HTMLElement | null;
    if (t?.tagName === 'BUTTON' && (e.key === 'Enter' || e.key === ' ')) return;
    e.stopPropagation();
    const c = keys.feed(e, { inInput: t === inputEl, filter: query });
    pending = keys.pending;
    if (!c) return;
    e.preventDefault();
    run(c);
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events -->
<div class="sw-scrim" class:sheet role="presentation" onclick={onclose} data-testid="book-switcher-scrim"></div>
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  class="sw"
  class:sheet
  role="dialog"
  aria-modal="true"
  aria-label={t.switcher.label}
  tabindex="-1"
  style:left={!sheet && pos ? pos.left + 'px' : null}
  style:top={!sheet && pos ? pos.top + 'px' : null}
  bind:this={panelEl}
  onkeydown={onkey}
  data-testid="book-switcher"
  data-mode={inInput ? 'input' : 'list'}
>
  <div class="sw-filter">
    <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="m10.5 10.5 3 3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
    <input
      class="sw-input"
      type="text"
      role="combobox"
      aria-expanded="true"
      aria-controls="sw-list"
      aria-activedescendant="sw-row-{clampRow(cursor, model.rows.length)}"
      aria-label={t.switcher.filterLabel}
      placeholder={t.switcher.filterPlaceholder}
      autocomplete="off"
      spellcheck="false"
      value={query}
      bind:this={inputEl}
      oninput={(e) => setQuery(e.currentTarget.value)}
      onfocus={() => (inInput = true)}
      data-testid="book-switcher-filter"
    />
    {#if pending}<span class="sw-pending mono">{pending}</span>{/if}
    <kbd class="sw-esc" aria-hidden="true">esc</kbd>
  </div>

  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div id="sw-list" class="sw-list" role="listbox" tabindex="-1" aria-label={t.switcher.list} bind:this={listEl} onfocus={() => (inInput = false)} data-testid="book-switcher-list">
    {#each model.groups as g, gi (g.key)}
      <div class="sw-group" role="group" aria-label={groupLabel(g)}>
        <div class="sw-head" aria-hidden="true">
          <LvIcon kind={g.server_url ? 'account' : 'book'} px={12} />
          <span class="sw-head-name">{groupLabel(g)}</span>
          <span class="sw-head-count">{plural(tc.count.books, g.books.length)}</span>
        </div>
        {#each model.rows as r, i (r.kind === 'book' ? 'b:' + r.book.id : 'a:' + r.id)}
          {#if r.kind === 'book' && r.group === gi}
            <!-- svelte-ignore a11y_click_events_have_key_events -->
            <div
              id="sw-row-{i}"
              class="sw-row"
              class:cursor={i === cursor}
              role="option"
              tabindex="-1"
              aria-selected={i === cursor}
              aria-current={r.book.id === books.activeID ? 'true' : undefined}
              data-row={i}
              data-hint-target
              data-hint-split
              onpointermove={() => (cursor = i)}
              onclick={(e) => (e.ctrlKey || e.metaKey ? onsplit?.(r.book) : activate(i))}
            >
              <BookRowContent book={r.book} n={r.n} active={r.book.id === books.activeID} {now} tall={sheet} />
            </div>
          {/if}
        {/each}
      </div>
    {/each}
    {#if model.bookCount === 0}
      <div class="sw-empty" data-testid="book-switcher-empty">{query ? t.switcher.emptyFiltered : t.switcher.empty}</div>
    {/if}
    <div class="sw-actions" role="group" aria-label={t.switcher.actions}>
      {#each model.rows as r, i (r.kind === 'book' ? 'b:' + r.book.id : 'a:' + r.id)}
        {#if r.kind === 'action'}
          <!-- svelte-ignore a11y_click_events_have_key_events -->
          <div
            id="sw-row-{i}"
            class="sw-row sw-action"
            class:cursor={i === cursor}
            role="option"
            tabindex="-1"
            aria-selected={i === cursor}
            data-row={i}
            data-action={r.id}
            data-hint-target
            onpointermove={() => (cursor = i)}
            onclick={() => activate(i)}
          >
            <span class="sw-act-ic" aria-hidden="true">
              {#if r.id === 'new'}
                <svg viewBox="0 0 16 16" width="14" height="14"><path d="M8 3v10M3 8h10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
              {:else if r.id === 'link'}
                <LvIcon kind="server" px={14} />
              {:else}
                <LvIcon kind="account" px={14} />
              {/if}
            </span>
            <span class="sw-act-label">{r.label}</span>
            {#if r.id === 'new'}<kbd class="sw-act-kbd" aria-hidden="true">a</kbd>{/if}
          </div>
        {/if}
      {/each}
    </div>
  </div>
  <footer class="sw-foot" aria-hidden="true" data-hint-skip>
    <span><kbd>↵</kbd> {t.switcher.footOpen}</span>
    <span><kbd>o</kbd> {t.switcher.footBeside}</span>
    <span><kbd>tab</kbd> {t.switcher.footList}</span>
    <span><kbd>f</kbd> {t.switcher.footHints}</span>
    <span class="sw-foot-stat mono">{plural(tc.count.books, model.bookCount)}</span>
  </footer>
  <div class="ui-sr-only" aria-live="polite">{query ? fmt(t.switcher.liveCount, { count: plural(tc.count.books, model.bookCount), q: query }) : ''}</div>
</div>

{#if hintsOpen}
  <HintOverlay.current root={() => panelEl} split={hintsSplit} onclose={() => { hintsOpen = false; void tick().then(() => (inInput ? inputEl?.focus() : listEl?.focus())); }} />
{/if}

<style>
  .sw-scrim { position: fixed; inset: 0; z-index: 290; background: transparent; }
  .sw-scrim.sheet { background: var(--scrim); animation: sw-fade var(--dur-fade) var(--ease) both; }
  @keyframes sw-fade { from { opacity: 0; } }
  .sw {
    position: fixed;
    z-index: 291;
    /* ~48–60 columns: wide enough for name · badge · notes · when · g<n>. */
    width: min(520px, calc(100vw - 16px));
    max-height: min(72vh, 600px);
    display: flex;
    flex-direction: column;
    /* Nearly opaque: the shell's text must not read through the filter. */
    background: color-mix(in oklch, var(--surface-1) 96%, transparent);
    -webkit-backdrop-filter: var(--glass-blur);
    backdrop-filter: var(--glass-blur);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-lg);
    box-shadow: var(--elev-4), var(--edge-light);
    overflow: hidden;
    outline: none;
    transform-origin: 24px 0;
    /* A short calm drop (≤ 160 ms); Reduce Motion kills it (app.css). */
    animation: sw-drop 150ms var(--ease) both;
  }
  @keyframes sw-drop { from { opacity: 0; transform: translateY(-6px) scale(0.985); } }
  .sw.sheet {
    left: 0;
    right: 0;
    top: 0;
    width: 100%;
    max-height: 82dvh;
    border-radius: 0 0 var(--radius-xl) var(--radius-xl);
    border-top: none;
    padding-top: env(safe-area-inset-top, 0);
    animation: sw-sheet 160ms var(--ease) both;
  }
  @keyframes sw-sheet { from { transform: translateY(-100%); } }
  .sw-filter { flex: none; display: flex; align-items: center; gap: var(--sp-2); height: 42px; padding: 0 var(--sp-3); border-bottom: 1px solid var(--hairline-soft); color: var(--ink-3); }
  .sw.sheet .sw-filter { height: 50px; }
  .sw-input { flex: 1; min-width: 0; border: none; outline: none; background: transparent; color: var(--color-text); font: inherit; font-size: var(--text-md); }
  .sw-input::placeholder { color: var(--ink-4); }
  .sw-pending { font-size: var(--text-2xs); color: var(--accent-ink); background: var(--accent-wash); padding: 1px 6px; border-radius: var(--radius-xs); }
  .sw-esc { opacity: 0.6; }
  .sw-list { flex: 1; min-height: 0; overflow-y: auto; padding: 6px; outline: none; }
  .sw-list:focus-visible { box-shadow: inset 0 0 0 1px var(--ring); }
  .sw-group { margin-bottom: var(--sp-2); }
  .sw-head { display: flex; align-items: center; gap: 6px; padding: 6px 10px 4px; font-size: var(--text-2xs); color: var(--ink-3); user-select: none; }
  .sw-head-name { font-family: var(--font-mono); font-weight: 600; color: var(--ink-2); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sw-head-count { margin-left: auto; color: var(--ink-4); font-variant-numeric: tabular-nums; }
  .sw-row { display: flex; align-items: center; gap: 8px; padding: 2px 10px; border-radius: var(--radius); cursor: pointer; user-select: none; transition: background var(--dur-tap) var(--ease); }
  .sw-row.cursor { background: color-mix(in oklch, var(--color-primary) 13%, var(--surface-1)); }
  .sw-row.cursor :global(.br-ic) { color: var(--color-primary); }
  .sw-actions { border-top: 1px solid var(--hairline-soft); margin-top: 2px; padding-top: 6px; }
  .sw-action { min-height: 30px; font-size: var(--text-sm); color: var(--ink-2); }
  .sw.sheet .sw-action { min-height: 44px; }
  .sw-act-ic { flex: none; display: grid; place-items: center; width: 15px; color: var(--ink-4); }
  .sw-action.cursor .sw-act-ic { color: var(--color-primary); }
  .sw-act-label { flex: 1; min-width: 0; }
  .sw-act-kbd { opacity: 0.6; }
  .sw-empty { padding: var(--sp-5) var(--sp-4); text-align: center; color: var(--ink-3); font-size: var(--text-sm); }
  .sw-foot { flex: none; display: flex; align-items: center; gap: var(--sp-3); min-height: 28px; padding: 0 var(--sp-3); border-top: 1px solid var(--hairline-soft); background: color-mix(in oklch, var(--surface-sunk) 50%, transparent); font-size: var(--text-2xs); color: var(--ink-3); white-space: nowrap; overflow: hidden; }
  .sw-foot kbd { margin-right: 3px; }
  .sw-foot-stat { margin-left: auto; color: var(--ink-4); font-variant-numeric: tabular-nums; }
  .mono { font-family: var(--font-mono); }
  @media (max-width: 480px) {
    .sw-foot span:not(.sw-foot-stat):nth-child(n + 3) { display: none; }
  }
</style>
