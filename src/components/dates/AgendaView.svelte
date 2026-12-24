<script lang="ts">
  // Agenda (SPEC-DATES §3, CONTRACT §3): the book's dated tasks, cards,
  // canvas nodes and notes from `agenda.read`, in sections Atrasadas /
  // Hoje / Amanhã / Próximos 7 dias / Mais tarde / Sem data (collapsed).
  // Each row: checkbox, title, chips, source breadcrumb; toggle,
  // reschedule (picker, quick dates, drag onto a section), open, open in
  // a split. Filters: tipo, tag, pessoa. Every write is an op.
  //
  // Keys: j/k move, x conclui, r reagenda, Enter abre, v abre ao lado,
  // gg/G, z dobra a seção, m (or right click, or ⋯) abre o menu do item
  // (… Transformar em nota: task.promote / card.promote, SPEC-TEMPLATES).
  import TaskStatusMark from '../TaskStatusMark.svelte';
  import { onDestroy, tick, untrack } from 'svelte';
  import { usePaneNotes } from '../../lib/pane-notes.ts';
  import { taskStatuses } from '../../lib/task-statuses.svelte.ts';
  import { AgendaStore, defaultWindow, linkedNoteID, rescheduleItem, toggleItem, type AgendaItem } from '../../lib/dates/agenda.svelte.ts';
  import { VerbHistory } from '../../lib/verb-history.ts';
  import { sections, dayLabel, sectionDate, sectionOf, type SectionId } from '../../lib/dates/when.ts';
  import { inlineTitle } from '../../lib/dates/inline.ts';
  import DateIcon from '../DateIcon.svelte';
  import t from '../../lib/i18n/catalog/dates.ts';
  import tc from '../../lib/i18n/catalog/common.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';
  import { motionAllowed } from '../../lib/motion.ts';
  import DatePicker from './DatePicker.svelte';
  import ItemMenu, { type ItemAction } from './ItemMenu.svelte';
  import { heldOnce } from '../../lib/held-key.ts';

  interface Props {
    vaultID: string;
    readOnly?: boolean;
    onopen: (noteID: string, split: boolean) => void;
    onflash: (text: string, tone?: 'info' | 'warn' | 'error') => void;
  }
  const { vaultID, readOnly = false, onopen, onflash }: Props = $props();
  // The pane's book (a cross-book pane's, SPEC-PARTE2 §3.1): its notes
  // and its task status registry.
  const bookNotes = usePaneNotes();
  const statusSet = $derived(taskStatuses.set(vaultID));

  type Kind = 'tasks' | 'cards' | 'canvas' | 'notes';
  const KIND_IDS: Kind[] = ['tasks', 'cards', 'canvas', 'notes'];
  const KINDS = $derived(KIND_IDS.map((id) => ({ id, label: t.kinds[id] })));
  let kinds = $state<Set<Kind>>(new Set(['tasks', 'cards', 'canvas', 'notes']));
  let tag = $state('');
  let person = $state('');
  let showDone = $state(false);

  const store = new AgendaStore(untrack(() => vaultID), () => ({ ...defaultWindow(), include: [...kinds, 'daily'].filter((k) => k !== 'daily'), done: showDone }));
  void store.load();
  onDestroy(() => store.destroy());

  // The feed changed a note (or the list): reload, debounced.
  let reloadTimer: ReturnType<typeof setTimeout> | null = null;
  let first = true;
  $effect(() => {
    void bookNotes().map((n) => n.updated_at).join('|');
    if (untrack(() => first)) {
      first = false;
      return;
    }
    if (reloadTimer) clearTimeout(reloadTimer);
    reloadTimer = setTimeout(() => void store.load(), 400);
  });
  onDestroy(() => reloadTimer && clearTimeout(reloadTimer));

  const kindKey: Record<string, Kind> = { task: 'tasks', card: 'cards', canvas: 'canvas', note: 'notes' };
  const allTags = $derived([...new Set(store.items.flatMap((i) => i.tags ?? []))].sort());
  const allPeople = $derived([...new Set(store.items.flatMap((i) => i.assignees ?? []))].sort());
  const visible = $derived(
    store.items.filter(
      (i) => i.kind !== 'daily' && kinds.has(kindKey[i.kind]) && (!tag || i.tags?.includes(tag)) && (!person || i.assignees?.includes(person)),
    ),
  );
  const groups = $derived.by(() => {
    const secs = sections();
    const m = new Map<SectionId, AgendaItem[]>(secs.map((s) => [s.id, []]));
    for (const it of visible) m.get(sectionOf(it, store.today))!.push(it);
    return secs.map((s) => ({ ...s, items: m.get(s.id)! }));
  });
  let collapsed = $state<Set<SectionId>>(new Set(['undated']));
  /** Rows in display order (collapsed sections hide theirs). */
  const rows = $derived(groups.flatMap((g) => (collapsed.has(g.id) ? [] : g.items)));
  let cursor = $state(0);
  const cur = $derived(rows[Math.min(cursor, rows.length - 1)] ?? null);

  let root = $state<HTMLDivElement | null>(null);
  let picker = $state<{ item: AgendaItem; top: number; left: number } | null>(null);
  let dragItem = $state<AgendaItem | null>(null);
  let dropOn = $state<SectionId | null>(null);
  let pendingG = false;
  let menu = $state<{ item: AgendaItem; x: number; y: number } | null>(null);

  const canPromote = (it: AgendaItem) => (it.kind === 'task' || it.kind === 'card') && !!it.addr && !readOnly;

  async function promote(it: AgendaItem): Promise<void> {
    if (readOnly) return onflash(t.err.readOnly, 'warn');
    const { promoteItemWithToast } = await import('../../lib/templates/templates.ts');
    await promoteItemWithToast(vaultID, it, (id) => onopen(id, false), () => void store.load());
  }

  function menuActions(it: AgendaItem): ItemAction[] {
    return [
      { id: 'open', label: t.menu.open, keys: '⏎', run: () => open(it) },
      { id: 'split', label: t.menu.openBeside, keys: 'v', run: () => open(it, true) },
      ...(it.linked_note ? [{ id: 'linked', label: t.menu.openNote, disabled: !linkedNoteID(it, bookNotes()), run: () => openLinked(it) }] : []),
      { id: 'reschedule', label: t.menu.reschedule, keys: 'r', disabled: readOnly || it.kind === 'daily', run: () => openPicker(it, root?.querySelector<HTMLElement>('[aria-current="true"] .ag-when') ?? null) },
      { id: 'promote', label: t.menu.promote, disabled: !canPromote(it), run: () => void promote(it) },
    ];
  }

  function openMenu(it: AgendaItem, x: number, y: number): void {
    menu = { item: it, x, y };
  }
  function menuAtCursor(): void {
    if (!cur) return;
    const r = root?.querySelector<HTMLElement>('[aria-current="true"]')?.getBoundingClientRect();
    openMenu(cur, (r?.left ?? 40) + 48, (r?.bottom ?? 80) - 4);
  }

  function toggleKind(k: Kind): void {
    const n = new Set(kinds);
    if (n.has(k) && n.size > 1) n.delete(k);
    else n.add(k);
    kinds = n;
    void store.load();
  }

  /** `u` undoes the agenda's writes (x, r, drags), newest first; `.`
   *  repeats the last one (x, or the same new date) on the cursor row. */
  const history = new VerbHistory<AgendaItem>();

  async function toggle(it: AgendaItem): Promise<void> {
    if (readOnly) return onflash(t.err.readOnly, 'warn');
    store.patch(it, { done: !it.done });
    const r = await toggleItem(vaultID, it, () => void store.load());
    if (!r.ok) onflash(r.error, 'warn');
    else history.record(r.undo, (x) => toggle(x));
    void store.load();
  }

  async function reschedule(it: AgendaItem, date: string | null): Promise<void> {
    picker = null;
    if (readOnly) return onflash(t.err.readOnly, 'warn');
    if (date === (it.due ?? it.date ?? null)) return;
    store.patch(it, { date: date ?? undefined, due: it.due || !it.date ? (date ?? undefined) : it.due, overdue: false });
    const r = await rescheduleItem(vaultID, it, date, () => void store.load());
    if (!r.ok) onflash(r.error, 'warn');
    else history.record(r.undo, (x) => reschedule(x, date));
    void store.load();
    void tick().then(() => root?.focus({ preventScroll: true }));
  }

  function openPicker(it: AgendaItem, anchor: HTMLElement | null): void {
    if (readOnly) return onflash(t.err.readOnly, 'warn');
    if (it.kind === 'daily') return;
    const box = root?.getBoundingClientRect();
    const r = anchor?.getBoundingClientRect();
    picker = { item: it, top: r && box ? r.bottom - box.top + (root?.scrollTop ?? 0) + 4 : 40, left: r && box ? Math.max(8, Math.min(r.left - box.left, box.width - 270)) : 16 };
  }

  function open(it: AgendaItem, split = false): void {
    if (it.note_id) onopen(it.note_id, split);
  }

  /** The promoted note a task or card stands for (linked_note). */
  function openLinked(it: AgendaItem, split = false): void {
    const id = linkedNoteID(it, bookNotes());
    if (id) onopen(id, split);
    else onflash(t.err.noteNotFound, 'warn');
  }

  function moveCursor(n: number): void {
    if (!rows.length) return;
    cursor = Math.max(0, Math.min(rows.length - 1, cursor + n));
    void tick().then(() => root?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest', behavior: motionAllowed() ? 'smooth' : 'auto' }));
  }

  function onkey(e: KeyboardEvent): void {
    if (picker || menu || e.metaKey || e.altKey) return;
    const t = e.target as HTMLElement;
    if (t.tagName === 'INPUT' || t.tagName === 'SELECT' || heldOnce(e)) return;
    const g = pendingG;
    pendingG = false;
    const k = e.key;
    if (e.ctrlKey) {
      if (k === 'v' && cur) {
        e.preventDefault();
        open(cur, true);
      }
      return;
    }
    let done = true;
    if (k === 'j' || k === 'ArrowDown') moveCursor(1);
    else if (k === 'k' || k === 'ArrowUp') moveCursor(-1);
    else if (k === 'G') moveCursor(rows.length);
    else if (k === 'g' && g) moveCursor(-rows.length);
    else if (k === 'g') pendingG = true;
    else if (k === 'x' && cur) void toggle(cur);
    else if (k === 'u' && !readOnly) void history.undo().then((err) => { if (err) onflash(err, 'warn'); void store.load(); });
    else if (k === '.' && !readOnly) {
      const err = history.repeat(cur);
      if (err) onflash(err, 'warn');
    }
    else if (k === 'r' && cur) openPicker(cur, root?.querySelector<HTMLElement>('[aria-current="true"] .ag-when') ?? null);
    else if (k === 'Enter' && cur) open(cur);
    else if (k === 'v' && cur) open(cur, true);
    else if (k === 'z' && cur) toggleSection(sectionOf(cur, store.today));
    else if (k === 'm' && cur) menuAtCursor();
    else done = false;
    if (done) e.preventDefault();
  }

  function toggleSection(id: SectionId): void {
    const n = new Set(collapsed);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    collapsed = n;
  }

  // ---- drag onto a section ----------------------------------------------------------
  function onDragStart(e: DragEvent, it: AgendaItem): void {
    if (readOnly || it.kind === 'daily') return e.preventDefault();
    dragItem = it;
    e.dataTransfer?.setData('text/plain', it.title);
    if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
  }
  function onDragOver(e: DragEvent, id: SectionId): void {
    if (!dragItem) return;
    const d = id === 'undated' ? null : sectionDate(id, store.today);
    if (id === 'overdue' || (d == null && id !== 'undated')) return;
    e.preventDefault();
    dropOn = id;
  }
  function onDrop(e: DragEvent, id: SectionId): void {
    e.preventDefault();
    const it = dragItem;
    dragItem = null;
    dropOn = null;
    if (!it || sectionOf(it, store.today) === id) return;
    void reschedule(it, id === 'undated' ? null : sectionDate(id, store.today));
  }

  const crumb = (it: AgendaItem) => it.note.replace(/\.(md|canvas)$/, '').split('/').join(' › ');
  const prioLabel = (p: string) => 'P' + p.slice(1);
  const rowIndex = (it: AgendaItem) => rows.indexOf(it);
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div class="ag" bind:this={root} tabindex="0" onkeydown={onkey} role="region" aria-label={t.agenda.label} data-testid="agenda-view">
  <div class="ag-filters" role="toolbar" aria-label={t.agenda.filters}>
    <div class="ui-seg" role="group" aria-label={t.agenda.kind}>
      {#each KINDS as k (k.id)}
        <button type="button" aria-pressed={kinds.has(k.id)} onclick={() => toggleKind(k.id)}>{k.label}</button>
      {/each}
    </div>
    {#if allTags.length}
      <select class="ui-input sm" bind:value={tag} aria-label={t.agenda.tag}>
        <option value="">{t.agenda.allTags}</option>
        {#each allTags as tg (tg)}<option value={tg}>#{tg}</option>{/each}
      </select>
    {/if}
    {#if allPeople.length}
      <select class="ui-input sm" bind:value={person} aria-label={t.agenda.person}>
        <option value="">{t.agenda.allPeople}</option>
        {#each allPeople as p (p)}<option value={p}>@{p}</option>{/each}
      </select>
    {/if}
    <label class="ag-done"><input type="checkbox" class="ui-switch" bind:checked={showDone} onchange={() => void store.load()} /> {t.agenda.showDone}</label>
  </div>

  {#if store.error}
    <div class="ag-empty warn" role="alert">{store.error} <button type="button" class="ui-btn sm" onclick={() => void store.load()} data-testid="agenda-retry">{tc.action.retry}</button></div>
  {:else if !store.items.length && store.loading}
    <div class="ag-empty">{t.agenda.loading}</div>
  {:else if !visible.length}
    <div class="ag-empty">{t.agenda.emptyBefore} <code>📅 2026-12-10</code> {t.agenda.emptyTask} <code>@&#123;2026-12-10&#125;</code> {t.agenda.emptyCard} <code>due:</code> {t.agenda.emptyNote}</div>
  {/if}

  {#each groups as g (g.id)}
    {#if g.items.length || (dragItem && g.id !== 'overdue')}
      <section
        class="ag-sec"
        class:drop={dropOn === g.id}
        data-section={g.id}
        aria-label={g.label}
        ondragover={(e) => onDragOver(e, g.id)}
        ondragleave={() => dropOn === g.id && (dropOn = null)}
        ondrop={(e) => onDrop(e, g.id)}
      >
        <button type="button" class="ag-sec-head" class:overdue={g.id === 'overdue'} aria-expanded={!collapsed.has(g.id)} onclick={() => toggleSection(g.id)}>
          <span class="chev" aria-hidden="true">{collapsed.has(g.id) ? '▸' : '▾'}</span>
          <span class="name">{g.label}</span>
          <span class="count">{g.items.length}</span>
        </button>
        {#if !collapsed.has(g.id)}
          <ul class="ag-list">
            {#each g.items as it (it.note + '|' + it.order + '|' + it.kind)}
              {@const i = rowIndex(it)}
              <li
                class="ag-item"
                class:done={it.done}
                class:dragging={dragItem === it}
                aria-current={i === cursor ? 'true' : undefined}
                draggable={!readOnly}
                ondragstart={(e) => onDragStart(e, it)}
                ondragend={() => { dragItem = null; dropOn = null; }}
                oncontextmenu={(e) => { e.preventDefault(); cursor = i; openMenu(it, e.clientX, e.clientY); }}
                data-testid="agenda-item"
              >
                {#if it.kind === 'task' || it.kind === 'card' || it.kind === 'note'}
                  <button
                    type="button"
                    class="ag-check"
                    class:on={it.done}
                    role="checkbox"
                    aria-checked={it.done}
                    aria-label={it.done ? t.menu.reopen : t.menu.complete}
                    disabled={readOnly}
                    onclick={() => { cursor = i; void toggle(it); }}
                  ><svg viewBox="0 0 16 16" width="10" height="10" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" /></svg></button>
                {:else}
                  <span class="ag-kind" title={t.agenda.canvasNode} aria-hidden="true">◇</span>
                {/if}
                <div class="ag-main">
                  <span class="ag-title-row"><TaskStatusMark status={it.status} set={statusSet} /><button type="button" class="ag-title" onclick={() => { cursor = i; open(it); }} title={t.agenda.openSource}>{@html inlineTitle(it.title || t.agenda.untitled)}</button></span>
                  <div class="ag-meta">
                    {#if it.date}
                      <button type="button" class="ag-chip ag-when" class:overdue={it.overdue} onclick={(e) => { cursor = i; openPicker(it, e.currentTarget); }} title={t.agenda.rescheduleKey}>
                        <DateIcon kind={it.overdue ? 'overdue' : it.time ? 'clock' : 'calendar'} />{dayLabel(store.today, it.date) + (it.end && it.end !== it.date ? ' – ' + dayLabel(store.today, it.end) : '') + (it.time ? ' · ' + it.time : '')}
                      </button>
                    {:else}
                      <button type="button" class="ag-chip ag-when ghost" onclick={(e) => { cursor = i; openPicker(it, e.currentTarget); }} title={t.agenda.giveDate}>{t.agenda.addDate}</button>
                    {/if}
                    {#if it.remind}<span class="ag-chip" title={fmt(t.agenda.remind, { when: it.remind })}><DateIcon kind="bell" />{it.remind.length >= 16 ? it.remind.slice(11) : '09:00'}</span>{/if}
                    {#if it.recurrence}<span class="ag-chip ag-icon" title={fmt(t.agenda.repeats, { rule: it.recurrence })} aria-label={fmt(t.agenda.repeats, { rule: it.recurrence })}><DateIcon kind="repeat" /></span>{/if}
                    {#if it.priority}<span class="ag-chip prio prio-{it.priority}">{prioLabel(it.priority)}</span>{/if}
                    {#each it.tags ?? [] as tg (tg)}<span class="ag-chip tag">#{tg}</span>{/each}
                    {#each it.assignees ?? [] as p (p)}<span class="ag-chip person">@{p}</span>{/each}
                    {#if it.linked_note}<button type="button" class="ag-chip ag-linked" onclick={(e) => { cursor = i; openLinked(it, e.metaKey || e.ctrlKey); }} title={fmt(t.agenda.openNoteNamed, { note: it.linked_note })} data-testid="agenda-linked-note">{t.agenda.openNote}</button>{/if}
                    {#if it.board}<span class="ag-chip lane">{it.board + (it.lane ? ' › ' + it.lane : '')}</span>{/if}
                    <span class="ag-crumb" title={it.note}>{crumb(it)}</span>
                  </div>
                </div>
                <button type="button" class="ui-btn ghost sm icon ag-split" onclick={() => open(it, true)} aria-label={t.agenda.openBeside} title={t.agenda.openBesideKey}>⇥</button>
                <button type="button" class="ui-btn ghost sm icon ag-split" onclick={(e) => { cursor = i; const r = e.currentTarget.getBoundingClientRect(); openMenu(it, r.left - 180, r.bottom + 4); }} aria-label={t.agenda.more} title={t.agenda.moreKey} data-testid="agenda-item-menu">⋯</button>
              </li>
            {/each}
          </ul>
        {/if}
      </section>
    {/if}
  {/each}
  {#if store.truncated}<p class="ag-empty">{t.agenda.truncated}</p>{/if}

  {#if menu}
    <ItemMenu x={menu.x} y={menu.y} actions={menuActions(menu.item)} onclose={() => { menu = null; root?.focus({ preventScroll: true }); }} />
  {/if}

  {#if picker}
    <div class="ag-picker" style="top: {picker.top}px; left: {picker.left}px">
      <DatePicker value={picker.item.date ?? null} today={store.today} onpick={(d) => picker && void reschedule(picker.item, d)} onclose={() => { picker = null; root?.focus({ preventScroll: true }); }} />
    </div>
  {/if}
</div>

<style>
  .ag { position: relative; display: flex; flex-direction: column; gap: var(--sp-3); padding: var(--sp-3) var(--sp-4) var(--sp-6); outline: none; min-height: 0; }
  .ag-filters { display: flex; flex-wrap: wrap; gap: var(--sp-2); align-items: center; }
  .ag-filters select { height: 28px; padding: 0 8px; font-size: var(--text-sm); width: auto; }
  .ag-done { display: inline-flex; gap: 6px; align-items: center; font-size: var(--text-sm); color: var(--ink-2); }
  .ag-empty { color: var(--ink-3); font-size: var(--text-sm); padding: var(--sp-4) 0; }
  .ag-empty.warn { color: var(--color-warning); }
  .ag-sec { border-radius: var(--radius); transition: background var(--dur-2) var(--ease); }
  .ag-sec.drop { background: var(--accent-wash); box-shadow: inset 0 0 0 1.5px var(--accent-line); }
  .ag-sec-head {
    display: flex; align-items: center; gap: 6px; width: 100%;
    background: none; border: 0; padding: 4px 2px; cursor: pointer;
    color: var(--ink-2); font: inherit; font-size: var(--text-xs); text-transform: uppercase; letter-spacing: var(--tracking-caps); font-weight: 600;
  }
  .ag-sec-head.overdue { color: var(--color-error); }
  .ag-sec-head .count { color: var(--ink-3); font-weight: 500; }
  .ag-sec-head .chev { width: 10px; color: var(--ink-3); }
  .ag-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
  .ag-item {
    display: flex; gap: 10px; align-items: flex-start;
    padding: 7px 8px; border-radius: var(--radius-sm);
    transition: background var(--dur-1) var(--ease), opacity var(--dur-2) var(--ease);
  }
  .ag-item:hover { background: var(--tint-hover); }
  .ag-item[aria-current='true'] { background: var(--tint-hover); box-shadow: inset 2px 0 0 var(--accent); }
  .ag-item.dragging { opacity: 0.45; }
  .ag-title-row { display: flex; align-items: center; gap: 6px; min-width: 0; }
  .ag-item.done .ag-title { color: var(--ink-3); text-decoration: line-through; }
  .ag-check {
    flex: none; width: 16px; height: 16px; margin-top: 3px; border-radius: 50%;
    border: 1.5px solid var(--hairline-strong); background: transparent; color: transparent;
    display: grid; place-items: center; cursor: pointer; padding: 0;
    transition: background var(--dur-1) var(--ease), border-color var(--dur-1) var(--ease), transform var(--dur-tap) var(--ease);
  }
  .ag-check:hover:not(:disabled) { border-color: var(--accent); }
  .ag-check:active:not(:disabled) { transform: scale(0.85); }
  .ag-check.on { background: var(--color-success); border-color: var(--color-success); color: var(--surface-0); }
  .ag-kind { flex: none; width: 16px; text-align: center; color: var(--ink-3); margin-top: 1px; }
  .ag-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
  .ag-title { all: unset; cursor: pointer; color: var(--color-text); font-size: var(--text-md); line-height: 1.35; overflow-wrap: anywhere; }
  .ag-title:hover { color: var(--accent-ink); }
  .ag-title:focus-visible { box-shadow: var(--focus-ring); border-radius: 3px; }
  .ag-title :global(code) { font-family: var(--font-mono); font-size: 0.9em; }
  .ag-title :global(.dl) { color: var(--accent-ink); }
  .ag-meta { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; font-size: var(--text-xs); color: var(--ink-3); }
  .ag-chip {
    display: inline-flex; align-items: center; gap: 3px; height: 18px; padding: 0 6px;
    border-radius: 999px; background: var(--tint-hover); color: var(--ink-2); border: 0; font: inherit; font-size: var(--text-xs);
  }
  .ag-chip.ag-icon { padding: 0 5px; }
  button.ag-chip { cursor: pointer; }
  button.ag-chip:hover { background: var(--tint-active); color: var(--color-text); }
  .ag-chip.ag-linked { color: var(--accent-ink); background: var(--accent-wash); }
  .ag-chip.ghost { background: transparent; border: 1px dashed var(--hairline-strong); }
  .ag-chip.overdue { color: color-mix(in srgb, var(--color-error) 72%, var(--ink-1)); background: color-mix(in srgb, var(--color-error) 8%, transparent); font-weight: 600; }
  .ag-chip.tag { color: var(--md-tag, var(--color-primary)); background: color-mix(in srgb, var(--md-tag, var(--color-primary)) 12%, transparent); }
  .ag-chip.prio { background: transparent; font-weight: 700; }
  .ag-chip.prio-p1 { color: var(--color-error); }
  .ag-chip.prio-p2 { color: var(--color-warning); }
  .ag-chip.prio-p3 { color: var(--color-info); }
  .ag-crumb { margin-left: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 40ch; }
  .ag-split { opacity: 0; transition: opacity var(--dur-1) var(--ease); }
  .ag-item:hover .ag-split, .ag-item[aria-current='true'] .ag-split, .ag-split:focus-visible { opacity: 1; }
  .ag-picker { position: absolute; z-index: 30; }
  .ag-picker :global(.dp) { position: static; }
</style>
