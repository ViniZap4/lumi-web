<script lang="ts">
  // The book's dates sheet (lazy chunk): Agenda and Calendário over the
  // stage, like the floating explorer (SPEC-PARTE2 §2: no new navigation
  // column). Opened by Space d a / Space d c, the palette or :agenda /
  // :calendario; Esc or q closes. Opening an item closes the sheet and
  // shows its note (here or in a split).
  import { onDestroy, onMount, untrack } from 'svelte';
  import { notes } from '../../lib/notes.svelte.ts';
  import { AgendaStore, linkedNoteID, openDaily, rescheduleItem, setTime, type AgendaItem } from '../../lib/dates/agenda.svelte.ts';
  import { addDays, monthGrid, todayLocal, weekStart } from '../../lib/dates/when.ts';
  import AgendaView from './AgendaView.svelte';
  import CalendarView from './CalendarView.svelte';
  import ItemMenu from './ItemMenu.svelte';

  interface Props {
    vaultID: string;
    view: 'agenda' | 'calendar';
    readOnly?: boolean;
    onview: (v: 'agenda' | 'calendar') => void;
    onopen: (noteID: string, split: boolean) => void;
    onclose: () => void;
    onflash: (text: string, tone?: 'info' | 'warn' | 'error') => void;
  }
  const { vaultID, view, readOnly = false, onview, onopen, onclose, onflash }: Props = $props();

  let panel = $state<HTMLDivElement | null>(null);
  let anchor = $state(todayLocal());
  let mode = $state<'month' | 'week'>('month');
  const range = $derived(mode === 'month' ? monthGrid(anchor) : [weekStart(anchor), addDays(weekStart(anchor), 6)]);
  const from = $derived(range[0]);
  const to = $derived(range[range.length - 1]);

  const cal = new AgendaStore(untrack(() => vaultID), () => ({ from, to, done: true, overdue: false }));
  let loadedKey = '';
  $effect(() => {
    if (view !== 'calendar') return;
    const key = from + to;
    if (key === loadedKey) return;
    loadedKey = key;
    void cal.load();
  });
  // Feed changes: reload the calendar window.
  let t: ReturnType<typeof setTimeout> | null = null;
  let seen = false;
  $effect(() => {
    void notes.list.map((n) => n.updated_at).join('|');
    if (!untrack(() => seen)) {
      seen = true;
      return;
    }
    if (untrack(() => view) !== 'calendar') return;
    if (t) clearTimeout(t);
    t = setTimeout(() => void cal.load(), 400);
  });
  onDestroy(() => {
    if (t) clearTimeout(t);
    cal.destroy();
  });

  onMount(() => {
    panel?.querySelector<HTMLElement>('[data-testid=agenda-view], [data-testid=calendar-view]')?.focus({ preventScroll: true });
  });

  function onkey(e: KeyboardEvent): void {
    const tg = e.target as HTMLElement;
    if (tg.tagName === 'INPUT' || tg.tagName === 'SELECT' || tg.closest('[data-testid=date-picker]')) return;
    if (e.key === 'Escape' || (e.key === 'q' && !e.metaKey && !e.ctrlKey)) {
      e.preventDefault();
      e.stopPropagation();
      onclose();
      return;
    }
    if (e.key === 'Tab' && !e.shiftKey && e.target === tg && tg.matches('[data-testid=agenda-view], [data-testid=calendar-view]')) {
      // Tab swaps Agenda / Calendário from the view root.
      e.preventDefault();
      onview(view === 'agenda' ? 'calendar' : 'agenda');
    }
    e.stopPropagation();
  }

  async function day(date: string): Promise<void> {
    if (readOnly) return onflash('Somente leitura: este livro não aceita novas notas.', 'warn');
    const r = await openDaily(vaultID, date);
    if ('error' in r) return onflash(r.error, 'warn');
    if (r.created) onflash('Nota do dia criada.');
    onopen(r.id, false);
  }

  let menu = $state<{ item: AgendaItem; x: number; y: number } | null>(null);
  async function promote(it: AgendaItem): Promise<void> {
    if (readOnly) return onflash('Somente leitura.', 'warn');
    const { promoteItemWithToast } = await import('../../lib/templates/templates.ts');
    await promoteItemWithToast(vaultID, it, (id) => onopen(id, false), () => void cal.load());
  }

  async function move(it: AgendaItem, date: string, time?: string): Promise<void> {
    if (readOnly) return onflash('Somente leitura.', 'warn');
    cal.patch(it, { date, due: it.due ? date : it.due, ...(time ? { time } : {}) });
    const r = await rescheduleItem(vaultID, it, date, () => void cal.load());
    if (!r.ok) onflash(r.error, 'warn');
    else if (time && time !== it.time && it.kind !== 'note') {
      const r2 = await setTime(vaultID, { ...it, date, due: it.due ? date : it.due }, time);
      if (!r2.ok) onflash(r2.error, 'warn');
    }
    void cal.load();
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="ds-scrim" onclick={(e) => e.target === e.currentTarget && onclose()}>
  <div class="ds" bind:this={panel} role="dialog" aria-modal="true" aria-label={view === 'agenda' ? 'Agenda' : 'Calendário'} tabindex="-1" onkeydown={onkey} data-testid="dates-sheet">
    <header class="ds-head">
      <div class="ui-seg" role="tablist" aria-label="Datas">
        <button type="button" role="tab" aria-selected={view === 'agenda'} class:active={view === 'agenda'} onclick={() => onview('agenda')} title="Agenda (Space d a)">Agenda</button>
        <button type="button" role="tab" aria-selected={view === 'calendar'} class:active={view === 'calendar'} onclick={() => onview('calendar')} title="Calendário (Space d c)">Calendário</button>
      </div>
      <span class="ds-hint">{view === 'agenda' ? 'j/k · x conclui · r reagenda · ⏎ abre · v ao lado · m menu' : 'h/j/k/l · [ ] · t hoje · m/w · ⏎ nota do dia'}</span>
      <button type="button" class="ui-btn ghost sm" onclick={() => void day(todayLocal())} disabled={readOnly} title="Nota de hoje (Space d h)">Hoje</button>
      <button type="button" class="ui-btn ghost sm icon" onclick={onclose} aria-label="Fechar" title="Fechar (Esc)">✕</button>
    </header>
    <div class="ds-body">
      {#if view === 'agenda'}
        <AgendaView {vaultID} {readOnly} {onopen} {onflash} />
      {:else}
        {#if cal.error}<p class="ds-err" role="alert">{cal.error}</p>{/if}
        <CalendarView
          items={cal.items}
          today={cal.today}
          {anchor}
          {mode}
          {readOnly}
          onanchor={(d) => (anchor = d)}
          onmode={(m) => (mode = m)}
          onday={(d) => void day(d)}
          onmove={(it, d, tm) => void move(it, d, tm)}
          onopen={(it, split) => it.note_id && onopen(it.note_id, split)}
          onmenu={(it, x, y) => (menu = { item: it, x, y })}
        />
        {#if menu}
          {@const it = menu.item}
          <ItemMenu
            x={menu.x}
            y={menu.y}
            actions={[
              { id: 'open', label: 'Abrir', keys: '⏎', disabled: !it.note_id, run: () => it.note_id && onopen(it.note_id, false) },
              { id: 'split', label: 'Abrir ao lado', keys: '⌘⏎', disabled: !it.note_id, run: () => it.note_id && onopen(it.note_id, true) },
              ...(it.linked_note ? [{ id: 'linked', label: 'Abrir nota', disabled: !linkedNoteID(it, notes.list), run: () => { const id = linkedNoteID(it, notes.list); if (id) onopen(id, false); } }] : []),
              { id: 'promote', label: 'Transformar em nota', disabled: readOnly || !((it.kind === 'task' || it.kind === 'card') && it.addr), run: () => void promote(it) },
            ]}
            onclose={() => (menu = null)}
          />
        {/if}
      {/if}
    </div>
  </div>
</div>

<style>
  .ds-scrim { position: fixed; inset: 0; z-index: 260; background: var(--scrim); display: flex; justify-content: center; align-items: stretch; padding: 5vh var(--sp-4) var(--sp-4); animation: ui-fade var(--dur-fade) var(--ease); }
  .ds {
    width: min(1100px, 100%);
    display: flex; flex-direction: column; min-height: 0;
    background: var(--glass-bg-strong);
    -webkit-backdrop-filter: var(--glass-blur);
    backdrop-filter: var(--glass-blur);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-lg);
    box-shadow: var(--elev-4), var(--edge-light);
    overflow: hidden; outline: none;
    animation: settle-in var(--spring-bouncy-ms) var(--spring-bouncy) both;
  }
  .ds-head { display: flex; align-items: center; gap: var(--sp-2); padding: var(--sp-2) var(--sp-3); border-bottom: 1px solid var(--hairline-soft); }
  .ds-hint { flex: 1; font-size: var(--text-xs); color: var(--ink-3); overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .ds-body { flex: 1; min-height: 0; overflow: auto; display: flex; flex-direction: column; }
  .ds-err { color: var(--color-warning); font-size: var(--text-sm); margin: var(--sp-2) var(--sp-4) 0; }
  @media (max-width: 720px) {
    .ds-scrim { padding: 0; }
    .ds { border-radius: 0; }
    .ds-hint { display: none; }
  }
</style>
