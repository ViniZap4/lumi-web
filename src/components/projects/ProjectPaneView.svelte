<script lang="ts">
  // The project note view (projects v2, owner 2026-12-03: "os projetos é
  // para abrir como um arquivo normal"). A `lumi: project` note opens in
  // any pane like a board or a canvas: Projeto · Backlog · Sprint ·
  // Roadmap · Issues · Relatórios are TABS of this view; the tab is
  // remembered per pane (PaneLeaf.tab, saved with the split layout) and
  // in the URL (`?view=roadmap`). The Nota switch shows the markdown.
  //
  // Keys (the tab's own keys come from each tab): 1–6 a tab, ]v / [v
  // next / previous tab, ? the tab's keys, :sprint close, :issue new …,
  // :plan, :roadmap months|weeks. Space and the pane keys reach the shell.
  import { onDestroy, onMount, tick, untrack } from 'svelte';
  import type { NoteViewProps } from '../../lib/note-views.ts';
  import { usePaneNotes } from '../../lib/pane-notes.ts';
  import { books } from '../../lib/books.svelte.ts';
  import { toasts } from '../../lib/toasts.svelte.ts';
  import { ProjectStore } from '../../lib/projects/store.svelte.ts';
  import { PROJECT_TABS, tabIndex, tabKeys, parseProjectEx, type ProjectTab } from '../../lib/projects/tabs.ts';
  import { legendWhileFocused } from '../../lib/view-legend.svelte.ts';
  import { motionAllowed } from '../../lib/motion.ts';
  import { ProjectActions, itemOf, type ProjectItem } from '../../lib/projects/actions.ts';
  import type { ProjectCreate } from '../../views/vault/workspace.svelte.ts';
  import ProjectHome from './ProjectHome.svelte';
  import BacklogView from './BacklogView.svelte';
  import SprintView from './SprintView.svelte';
  import RoadmapView from './RoadmapView.svelte';
  import IssuesView from './IssuesView.svelte';
  import ReportsView from './ReportsView.svelte';
  import CreateDialog from './CreateDialog.svelte';
  import tp from '../../lib/i18n/catalog/projects.ts';
  import { fmt, plural } from '../../lib/i18n/core.svelte.ts';
  // A cross-book pane's views resolve in that pane's book (SPEC-PARTE2 §3.1).
  const paneNotes = usePaneNotes();

  const p: NoteViewProps = $props();
  const readOnly = $derived(books.isReadOnly(p.vaultID));
  // `Space P c` (the v2 Ciclo) reads as the Sprint tab here.
  const tab = $derived<ProjectTab>(p.tab === 'cycle' ? 'sprint' : PROJECT_TABS.some((t) => t.id === p.tab) ? (p.tab as ProjectTab) : 'home');

  const store = new ProjectStore(untrack(() => p.vaultID));
  let root = $state<HTMLElement | null>(null);
  let creating = $state<ProjectCreate | null>(null);
  let help = $state(false);
  /** Slide direction of the last tab switch (shared axis). */
  let dir = $state(0);
  let planOnce = $state(false);

  onMount(() => {
    void store.init(p.notePath);
    // Space P l (planejar): the Backlog in plan mode, once.
    const onplan = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== p.notePath) return;
      planOnce = true;
      try {
        sessionStorage.removeItem('lumi.project.plan');
      } catch {
        /* ignore */
      }
      setTab('backlog');
    };
    try {
      if (sessionStorage.getItem('lumi.project.plan') === p.notePath) {
        sessionStorage.removeItem('lumi.project.plan');
        planOnce = true;
      }
    } catch {
      /* ignore */
    }
    window.addEventListener('lumi-project-plan', onplan);
    if (p.active) void tick().then(focusTab);
    return () => window.removeEventListener('lumi-project-plan', onplan);
  });
  // The tab renders once the project is read: hand it the keyboard.
  $effect(() => {
    if (!store.path) return;
    untrack(() => {
      if (document.activeElement === root) void tick().then(focusTab);
    });
  });
  // Feed changes (any note of the book): re-read the project, debounced.
  let t: ReturnType<typeof setTimeout> | null = null;
  let seen = false;
  $effect(() => {
    void paneNotes().map((n) => n.updated_at).join('|');
    if (!untrack(() => seen)) {
      seen = true;
      return;
    }
    if (t) clearTimeout(t);
    t = setTimeout(() => void store.changed(), 500);
  });
  onDestroy(() => {
    if (t) clearTimeout(t);
    store.destroy();
  });

  function flash(text: string, tone: 'info' | 'warn' | 'error' = 'info'): void {
    toasts.push(text, tone);
  }

  function setTab(next: ProjectTab): void {
    if (next === tab) return;
    dir = tabIndex(next) > tabIndex(tab) ? 1 : -1;
    p.ontab?.(next);
    void tick().then(focusTab);
  }

  /** Focus the tab's keyboard root (its section), so its keys work. */
  function focusTab(): void {
    const el = root?.querySelector<HTMLElement>('.pv-body [tabindex="0"], .pv-body [data-row], .pv-body button');
    (el ?? root)?.focus({ preventScroll: true });
  }

  function openPath(path: string | null | undefined, split = false): void {
    const id = path ? paneNotes().find((n) => n.path === path)?.id : null;
    if (!id) return flash(tp.pane.noteNotFound, 'warn');
    if (p.opennote) p.opennote(id, split);
    else p.openLink('/' + path!, split ? 'vsplit' : 'current');
  }

  // ---- vim verbs and counts (keymap `project`, E12) --------------------------
  const actions = new ProjectActions(untrack(() => p.vaultID), untrack(() => p.notePath), () => void store.changed(), paneNotes);
  // The tabs' own writes (dates, cells, plans) join the view's `u` / `.`.
  store.onWrite = (cs, rep) => actions.record(cs, rep);
  /** `dd` asked: the item waiting for y / n. */
  let confirm = $state<ProjectItem | null>(null);
  let dPending = false;
  let count = '';
  const MOTION = new Set(['j', 'k', 'h', 'l', 'J', 'K', 'H', 'L', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight']);

  /** Counts (capture phase, before the tab's own keys): 1–6 are tabs, so
   *  a count starts with 7–9 and then takes any digit (71j). A counted
   *  motion repeats on its target. */
  function oncapture(e: KeyboardEvent): void {
    // `dd`'s inline y / n answers first (before the tab's own n, y …).
    if (confirm && !e.metaKey && !e.ctrlKey && !['Shift', 'Alt', 'Meta', 'Control'].includes(e.key)) {
      e.preventDefault();
      e.stopPropagation();
      const it = confirm;
      confirm = null;
      if (e.key === 'y' || e.key === 'Y' || e.key === 'Enter') void verb('archive', it);
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey || !e.isTrusted) return;
    if ((e.target as HTMLElement).closest('input, select, textarea, [contenteditable="true"]')) return;
    if (/^[0-9]$/.test(e.key) && (count !== '' || /^[7-9]$/.test(e.key))) {
      count += e.key;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const n = Math.min(500, Number(count || '1'));
    count = '';
    if (n > 1 && MOTION.has(e.key)) {
      const t = e.target as HTMLElement;
      const { key, shiftKey } = e;
      queueMicrotask(() => {
        for (let i = 1; i < n; i++) (document.activeElement ?? t).dispatchEvent(new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true }));
      });
    }
  }

  /** The item under the cursor: the focused row, else the tab's cursor row. */
  function current(): ProjectItem | null {
    return itemOf(document.activeElement) ?? itemOf(root?.querySelector('[data-item][data-cur="true"]'));
  }
  async function verb(v: 'toggle' | 'archive' | 'repeat', it: ProjectItem | null): Promise<void> {
    if (readOnly) return flash(tp.pane.readOnly, 'warn');
    if (v === 'repeat') {
      const err = await actions.repeat(it, tab);
      if (err) flash(err, 'warn');
      return;
    }
    if (!it) return flash(tp.pane.noItem, 'warn');
    const err = await actions.run(v, it);
    if (err) flash(err, 'warn');
  }

  let pendingBracket: string | null = null;
  function onkey(e: KeyboardEvent): void {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    const tg = e.target as HTMLElement;
    if (tg.closest('input, select, textarea, [contenteditable="true"], [role="dialog"]')) return;
    if (pendingBracket) {
      const b = pendingBracket;
      pendingBracket = null;
      if (e.key === 'v') {
        e.preventDefault();
        const i = tabIndex(tab) + (b === ']' ? 1 : -1);
        setTab(PROJECT_TABS[(i + PROJECT_TABS.length) % PROJECT_TABS.length].id);
        return;
      }
    }
    if (e.key === ']' || e.key === '[') {
      pendingBracket = e.key;
      e.preventDefault();
      return;
    }
    if (/^[1-6]$/.test(e.key)) {
      e.preventDefault();
      setTab(PROJECT_TABS[Number(e.key) - 1].id);
      return;
    }
    const d = dPending;
    dPending = false;
    switch (e.key) {
      case 'x':
        e.preventDefault();
        void verb('toggle', current());
        return;
      case 'd':
        e.preventDefault();
        if (!d) dPending = true;
        else if (readOnly) flash(tp.pane.readOnly, 'warn');
        else confirm = current();
        if (d && !confirm && !readOnly) flash(tp.pane.noItem, 'warn');
        return;
      case 'u':
        e.preventDefault();
        void actions.undo().then((err) => err && flash(err, 'warn'));
        return;
      case '.':
        e.preventDefault();
        void verb('repeat', current());
        return;
    }
    if (e.key === '?') {
      e.preventDefault();
      help = !help;
      return;
    }
    if (e.key === 'Escape' && help) {
      e.preventDefault();
      help = false;
    }
  }

  /** `:` commands while this view had the keyboard. */
  function ex(line: string): boolean {
    const c = parseProjectEx(line);
    if (!c) return false;
    switch (c.kind) {
      case 'tab':
        setTab(c.tab);
        if (c.plan) planOnce = true;
        return true;
      case 'issue':
        if (readOnly) return flash(tp.pane.readOnly, 'warn'), true;
        creating = 'issue';
        return true;
      case 'sprint-new':
        creating = 'sprint';
        return true;
      case 'sprint-close':
        store.intent = 'close';
        setTab('sprint');
        return true;
      case 'roadmap-zoom':
        try {
          sessionStorage.setItem('lumi.roadmap.zoom', c.zoom);
        } catch {
          /* ignore */
        }
        window.dispatchEvent(new CustomEvent('lumi-roadmap-zoom', { detail: c.zoom }));
        setTab('roadmap');
        return true;
    }
  }

  const legend = $derived({ mode: tp.pane.legendMode, items: tabKeys(tab), ex });
  const name = $derived(store.current ? `${store.current.key ? store.current.key + ' · ' : ''}${store.current.title ?? store.dir}` : (p.title ?? tp.pane.project));
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<section class="pv" data-space-leader onkeyupcapture={(e) => { if (e.key === ' ' && (e.target as HTMLElement).matches('button, [role="button"]')) e.preventDefault(); }} bind:this={root} tabindex="-1" onkeydown={onkey} onkeydowncapture={oncapture} onfocus={(e) => { if (e.target === root) focusTab(); }} use:legendWhileFocused={legend} aria-label={fmt(tp.pane.aria, { name })} data-testid="project-view">
  <header class="pv-bar">
    <span class="pv-name" title={p.notePath}>{name}</span>
    <div class="ui-seg pv-tabs" role="tablist" aria-label={tp.pane.views}>
      {#each PROJECT_TABS as v, i (v.id)}
        <button type="button" role="tab" aria-selected={tab === v.id} class:active={tab === v.id} onclick={() => setTab(v.id)} title={fmt(tp.pane.tabTitle, { label: v.label, n: i + 1, key: v.key })} data-testid={`project-tab-${v.id}`}>
          <span class="pv-n" aria-hidden="true">{i + 1}</span>{v.label}
        </button>
      {/each}
    </div>
    <span class="pv-spacer"></span>
    {#if p.onsource}<button type="button" class="ui-btn ghost sm" onclick={() => p.onsource?.()} title={tp.pane.noteTitle}>{tp.pane.note}</button>{/if}
    {#if p.paneControls}{@render p.paneControls()}{/if}
  </header>
  <div class="pv-body">
    {#if store.error}<p class="pv-err" role="alert">{store.error}</p>{/if}
    {#if store.loading && !store.path}
      <div class="pv-skel" aria-busy="true">{#each [62, 88, 74, 91] as w, i (i)}<span class="skeleton" style="width: {w}%"></span>{/each}</div>
    {:else if store.path}
      {#key tab}
        <div class="pv-tab" style="--dir: {dir}" class:anim={dir !== 0 && motionAllowed()} data-tab={tab}>
          {#if tab === 'home'}
            <ProjectHome {store} {readOnly} oncreate={(c) => (creating = c)} onview={(v) => setTab(v)} open={openPath} onflash={flash} />
          {:else if tab === 'backlog'}
            <BacklogView {store} {readOnly} plan={planOnce} oncreate={(c) => (creating = c)} open={openPath} onflash={flash} />
          {:else if tab === 'sprint'}
            <SprintView {store} {readOnly} oncreate={(c) => (creating = c)} open={openPath} onflash={flash} />
          {:else if tab === 'roadmap'}
            <RoadmapView {store} {readOnly} open={openPath} onflash={flash} />
          {:else if tab === 'issues'}
            <IssuesView {store} {readOnly} oncreate={(c) => (creating = c)} open={openPath} onflash={flash} />
          {:else}
            <ReportsView {store} open={openPath} onflash={flash} />
          {/if}
        </div>
      {/key}
    {/if}
    {#if confirm}
      <div class="pv-confirm" role="alertdialog" aria-label={tp.pane.archiveQ} data-testid="project-confirm">
        {tp.pane.archive} <strong>{confirm.label}</strong>? <kbd>y</kbd> / <kbd>n</kbd>
      </div>
    {/if}
    {#if help}
      <div class="pv-help" role="note" data-testid="project-help">
        <h4>{fmt(tp.pane.keysTitle, { tab: PROJECT_TABS[tabIndex(tab)].label })}</h4>
        <dl>
          {#each tabKeys(tab) as k (k.keys)}<dt><kbd>{k.keys}</kbd></dt><dd>{k.label}</dd>{/each}
        </dl>
        <p class="pv-help-foot">{tp.pane.helpFoot}</p>
      </div>
    {/if}
  </div>
  {#if creating}
    <CreateDialog
      {store}
      kind={creating}
      onclose={() => {
        creating = null;
        void tick().then(focusTab);
      }}
      oncreated={(path) => {
        creating = null;
        void store.changed();
        if (path) flash(fmt(tp.pane.created, { path }));
        void tick().then(focusTab);
      }}
      onflash={flash}
    />
  {/if}
</section>

<style>
  .pv { display: flex; flex-direction: column; height: 100%; min-height: 0; outline: none; background: var(--surface-0); position: relative; }
  .pv-bar {
    display: flex; align-items: center; gap: var(--sp-2);
    min-height: 36px; padding: 3px 8px 3px 14px; box-sizing: border-box;
    border-bottom: 1px solid var(--hairline); min-width: 0;
  }
  .pv-name { font-weight: 600; font-size: var(--text-md); color: var(--ink-1); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 28ch; }
  .pv-tabs { overflow-x: auto; scrollbar-width: none; flex: none; max-width: 100%; }
  .pv-tabs button { display: inline-flex; align-items: center; gap: 5px; }
  .pv-n { font-size: 10px; font-variant-numeric: tabular-nums; color: var(--ink-4, var(--ink-3)); opacity: 0.75; }
  .pv-tabs button.active .pv-n { color: var(--accent-ink, var(--accent)); opacity: 1; }
  .pv-spacer { flex: 1; }
  .pv-body { flex: 1; min-height: 0; overflow: auto; display: flex; flex-direction: column; position: relative; }
  .pv-tab { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  /* Shared-axis slide on the snappy spring (≤ 220 ms), transform +
     opacity only; off under Reduce Motion (motionAllowed). */
  .pv-tab.anim { animation: pv-in var(--spring-snappy-ms, 200ms) var(--spring-snappy, cubic-bezier(0.2, 0.9, 0.3, 1)) both; }
  @keyframes pv-in {
    from { opacity: 0; transform: translateX(calc(var(--dir) * 28px)); }
    to { opacity: 1; transform: none; }
  }
  .pv-err { color: var(--color-warning); font-size: var(--text-sm); margin: var(--sp-2) var(--sp-4) 0; }
  .pv-skel { display: flex; flex-direction: column; gap: 12px; padding: var(--sp-5); }
  .pv-skel .skeleton { height: 14px; border-radius: 6px; }
  .pv-confirm {
    position: absolute; left: 50%; bottom: var(--sp-4); transform: translateX(-50%); z-index: 6;
    padding: 8px 14px; border-radius: var(--radius-lg); font-size: var(--text-sm);
    background: var(--glass-bg-strong); -webkit-backdrop-filter: var(--glass-blur); backdrop-filter: var(--glass-blur);
    border: 1px solid color-mix(in oklch, var(--color-warning) 50%, transparent); box-shadow: var(--elev-3);
    animation: settle-in var(--spring-snappy-ms) var(--spring-snappy) both;
  }
  .pv-confirm kbd { font-family: var(--font-mono); font-size: 11px; padding: 0 5px; border-radius: 4px; border: 1px solid var(--hairline); }
  .pv-help {
    position: absolute; right: var(--sp-3); top: var(--sp-3); z-index: 5;
    width: min(340px, calc(100% - 24px)); max-height: calc(100% - 24px); overflow: auto;
    padding: var(--sp-3) var(--sp-4);
    background: var(--glass-bg-strong); -webkit-backdrop-filter: var(--glass-blur); backdrop-filter: var(--glass-blur);
    border: 1px solid var(--hairline); border-radius: var(--radius-lg); box-shadow: var(--elev-3);
    animation: settle-in var(--spring-snappy-ms) var(--spring-snappy) both;
  }
  .pv-help h4 { margin: 0 0 var(--sp-2); font-size: var(--text-sm); }
  .pv-help dl { display: grid; grid-template-columns: auto 1fr; gap: 4px 12px; margin: 0; font-size: var(--text-xs); }
  .pv-help dt { white-space: nowrap; }
  .pv-help dd { margin: 0; color: var(--ink-2); }
  .pv-help kbd { font-family: var(--font-mono); font-size: 11px; padding: 1px 5px; border-radius: 4px; background: var(--surface-2); border: 1px solid var(--hairline); }
  .pv-help-foot { margin: var(--sp-2) 0 0; color: var(--ink-3); font-size: var(--text-xs); }
  @media (max-width: 720px) {
    .pv-bar { flex-wrap: wrap; padding-left: var(--sp-3); }
    .pv-tabs { order: 3; width: 100%; }
    .pv-n { display: none; }
  }
</style>
