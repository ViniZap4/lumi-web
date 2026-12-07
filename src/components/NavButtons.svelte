<script lang="ts">
  // The pane's ‹ › (SPEC-NAVEGACAO §1.4): back / forward in that pane's
  // own history. Dimmed (not hidden) at the ends; a long press or a
  // right-click lists the entries to jump to one.
  import { maybeWorkspace } from '../views/vault/context.ts';
  import tn from '../lib/i18n/catalog/nav.ts';
  import { lazyComponent } from '../views/vault/lazy.svelte.ts';
  const NavList = lazyComponent(() => import('./NavList.svelte'));

  interface Props {
    /** The pane whose history this is (default: the focused one). */
    leaf?: string;
  }
  const { leaf }: Props = $props();
  const ws = maybeWorkspace();
  const nav = $derived(ws?.nav ?? null);
  const id = $derived(leaf ?? ws?.panes.activeLeafId ?? '');
  const canBack = $derived(!!nav?.canBack(id));
  const canForward = $derived(!!nav?.canForward(id));
  let list = $state<{ x: number; y: number } | null>(null);
  let timer: ReturnType<typeof setTimeout> | null = null;

  function press(e: PointerEvent): void {
    if (e.button !== 0) return;
    const el = e.currentTarget as HTMLElement;
    timer = setTimeout(() => {
      timer = null;
      const r = el.getBoundingClientRect();
      list = { x: r.left, y: r.bottom + 4 };
    }, 450);
  }
  function release(): void {
    if (timer) clearTimeout(timer);
    timer = null;
  }
  function menu(e: MouseEvent): void {
    e.preventDefault();
    list = { x: e.clientX, y: e.clientY };
  }
</script>

{#if ws}
<span class="nav-btns" role="group" aria-label={tn.history.list} data-testid="nav-buttons">
  <button class="ui-btn ghost sm icon" type="button" disabled={!canBack} aria-label={tn.history.back} title={tn.history.backTitle}
    onclick={() => nav?.back(id)} onpointerdown={press} onpointerup={release} onpointerleave={release} oncontextmenu={menu} data-testid="nav-back">
    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="m10 3.5-4.5 4.5 4.5 4.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
  </button>
  <button class="ui-btn ghost sm icon" type="button" disabled={!canForward} aria-label={tn.history.forward} title={tn.history.forwardTitle}
    onclick={() => nav?.forward(id)} onpointerdown={press} onpointerup={release} onpointerleave={release} oncontextmenu={menu} data-testid="nav-forward">
    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="m6 3.5 4.5 4.5L6 12.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
  </button>
</span>
{#if list && nav && NavList.current}
  <NavList.current x={list.x} y={list.y} {nav} leaf={id} onclose={() => (list = null)} />
{/if}
{/if}

<style>
  .nav-btns { display: inline-flex; align-items: center; gap: 1px; flex: none; }
  .nav-btns button:disabled { opacity: 0.35; }
</style>
