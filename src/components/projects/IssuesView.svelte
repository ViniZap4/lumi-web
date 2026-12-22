<script lang="ts">
  // Issues (SPEC-PROJECTS §4.5): the project's issues (`issue.list`) as a
  // table — sort by a header (or `s`), filters, grouping, and inline
  // edits through `issue.set` (optimistic, reverted on error). Keys:
  // j/k rows, h/l cells, e edits the focused cell, Enter opens, Esc
  // cancels an edit, n new issue. At phone width rows become cards.
  import { ChangeFlash } from '../../lib/change-flash.ts';
  import { motionAllowed } from '../../lib/motion.ts';
  import { tick } from 'svelte';
  import { listIssues, setIssue, ProjectOpError, type Issue, type IssueField } from '../../lib/projects/api.ts';
  import type { ProjectStore } from '../../lib/projects/store.svelte.ts';
  import type { ProjectCreate, ProjectView } from '../../views/vault/workspace.svelte.ts';
  import {
    ISSUE_COLUMNS,
    GROUPS,
    COMMON_STATUSES,
    cellText,
    sortIssues,
    filterIssues,
    groupIssues,
    facets,
    editValue,
    patchIssue,
    nameOf,
    type GroupBy,
    type IssueCol,
    type IssueQuery,
  } from '../../lib/projects/issues-table.ts';
  import { saving } from '../../lib/unsaved.ts';
  import tp from '../../lib/i18n/catalog/projects.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';

  interface Props {
    store: ProjectStore;
    readOnly?: boolean;
    plan?: boolean;
    oncreate?: (c: ProjectCreate) => void;
    onview?: (v: ProjectView) => void;
    open: (path: string | null | undefined, split?: boolean) => void;
    onflash: (text: string, tone?: 'info' | 'warn' | 'error') => void;
  }
  const { store, readOnly = false, oncreate, open, onflash }: Props = $props();

  let all = $state.raw<Issue[]>([]);
  let loaded = $state(false);
  let error = $state<string | null>(null);
  let sortCol = $state<IssueCol>('key');
  let sortDir = $state<1 | -1>(1);
  let group = $state<GroupBy>('none');
  let q = $state<IssueQuery>({ state: 'open' });
  let row = $state(0);
  let col = $state(1);
  let editing = $state<{ path: string; col: IssueCol } | null>(null);
  let draft = $state<string | number>('');
  let root = $state<HTMLElement | null>(null);

  $effect(() => {
    void store.rev;
    const p = store.path;
    if (!p) return;
    const ctl = new AbortController();
    listIssues(store.vaultID, p, {}, ctl.signal).then(
      (l) => {
        all = l;
        loaded = true;
        error = null;
      },
      (e) => {
        if (!ctl.signal.aborted) error = e instanceof ProjectOpError ? e.message : tp.issues.readFailed;
      },
    );
    return () => ctl.abort();
  });

  // Rows changed by a re-read (a collaborator, another pane) pulse once.
  const changes = new ChangeFlash();
  let flashing = $state<Set<string>>(new Set());
  $effect(() => {
    const l = all;
    if (!loaded) return;
    const ch = changes.next(l, (i) => i.path, (i) => JSON.stringify(i));
    if (!ch.size || !motionAllowed()) return;
    flashing = ch;
    const t = setTimeout(() => (flashing = new Set()), 1100);
    return () => clearTimeout(t);
  });
  const shown = $derived(sortIssues(filterIssues(all, q), sortCol, sortDir));
  const groups = $derived(groupIssues(shown, group));
  const flat = $derived(groups.flatMap((g) => g.issues));
  const fx = $derived(facets(all));
  const statusOptions = $derived([...new Set([...fx.statuses, ...COMMON_STATUSES])]);
  const epics = $derived(store.status?.epics ?? []);
  const milestones = $derived(store.status?.milestones ?? []);
  const sprints = $derived((store.status?.sprints ?? []).filter((s) => s.status !== 'closed'));
  const totalEst = $derived(Math.round(shown.reduce((s, i) => s + (i.est ?? 0), 0) * 100) / 100);

  function sortBy(c: IssueCol): void {
    if (sortCol === c) sortDir = sortDir === 1 ? -1 : 1;
    else {
      sortCol = c;
      sortDir = 1;
    }
  }

  const editable = (c: IssueCol) => !readOnly && !!ISSUE_COLUMNS.find((x) => x.id === c)?.field;

  async function beginEdit(i: Issue, c: IssueCol): Promise<void> {
    if (!editable(c)) return;
    editing = { path: i.path, col: c };
    draft =
      c === 'assignee' ? (i.assignee ?? '') : c === 'est' ? String(i.est ?? '') : c === 'sprint' ? (i.sprint ?? '') : c === 'epic' ? (i.epic ?? '') : c === 'milestone' ? (i.milestone ?? '') : c === 'status' ? (i.status ?? '') : c === 'due' ? (i.due ?? '') : c === 'title' ? i.title : '';
    await tick();
    const el = root?.querySelector<HTMLInputElement | HTMLSelectElement>('[data-edit]');
    el?.focus();
    if (el instanceof HTMLInputElement) el.select();
  }

  function cancelEdit(): void {
    editing = null;
    void tick().then(() => root?.focus({ preventScroll: true }));
  }

  async function saveEdit(): Promise<void> {
    const ed = editing;
    if (!ed) return;
    editing = null;
    const field = ISSUE_COLUMNS.find((x) => x.id === ed.col)?.field;
    const issue = all.find((i) => i.path === ed.path);
    void tick().then(() => root?.focus({ preventScroll: true }));
    if (!field || !issue) return;
    const isLink = field === 'sprint' || field === 'epic' || field === 'milestone';
    const text = String(draft ?? '');
    // Links go by file stem (the planner resolves names against the project).
    const r = isLink ? { ok: true as const, value: text ? nameOf(text) : null } : editValue(field, text);
    if (!r.ok) return onflash(r.error, 'warn');
    if (field === 'title' && !r.value) return onflash(tp.issues.titleEmpty, 'warn');
    await setCell(issue, ed.col, field as IssueField, r.value, isLink ? text || null : r.value);
  }

  /** One cell = one issue.set = one `u`. `.` sets the same value in the
   *  same column of the issue under the cursor (not the title: a title is
   *  never copied onto another issue). */
  let alive = true;
  $effect(() => () => (alive = false));
  async function setCell(issue: Issue, c: IssueCol, field: IssueField, value: unknown, shownValue: unknown): Promise<void> {
    const before = all;
    all = all.map((i) => (i.path === issue.path ? patchIssue(i, field, shownValue) : i));
    const again = field === 'title' ? null : {
      tab: 'issues',
      run: () => {
        if (!alive) return false;
        const target = flat[row];
        if (target && !readOnly) void setCell(target, c, field, value, shownValue);
        return true;
      },
    };
    try {
      await saving(setIssue(store.vaultID, issue.path, field, value, undefined, (cs) => store.wrote(cs, again)));
      void store.changed();
    } catch (e) {
      all = before;
      onflash(e instanceof ProjectOpError ? e.message : tp.issues.editFailed, 'warn');
    }
  }

  function onEditKey(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      cancelEdit();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      void saveEdit();
    } else e.stopPropagation();
  }

  // Projects v2 keymap (Issues tab): h/j/k/l cell, gg/G, ⏎/e edit the
  // cell (⏎ commits = one issue.set, Esc cancels), o opens the issue
  // beside, s/S sort the column asc/desc, gr group by the column, / filter,
  // a new issue, yy copy the link.
  let gPending = false;
  let yPending = false;
  const GROUPABLE: Partial<Record<IssueCol, GroupBy>> = { status: 'status', sprint: 'sprint', epic: 'epic', milestone: 'milestone', assignee: 'assignee' };
  function onkey(e: KeyboardEvent): void {
    if (editing || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target as HTMLElement;
    if (t.tagName === 'INPUT' || t.tagName === 'SELECT') return;
    const n = flat.length;
    const g = gPending;
    const y = yPending;
    gPending = false;
    yPending = false;
    const c = ISSUE_COLUMNS[col].id;
    switch (e.key) {
      case 'j':
      case 'ArrowDown':
        row = Math.min(n - 1, row + 1);
        break;
      case 'k':
      case 'ArrowUp':
        row = Math.max(0, row - 1);
        break;
      case 'h':
      case 'ArrowLeft':
        col = Math.max(0, col - 1);
        break;
      case 'l':
      case 'ArrowRight':
        col = Math.min(ISSUE_COLUMNS.length - 1, col + 1);
        break;
      case 'g':
        if (g) row = 0;
        else gPending = true;
        break;
      case 'r':
        if (!g) return;
        group = group === GROUPABLE[c] ? 'none' : (GROUPABLE[c] ?? 'none');
        break;
      case 'G':
        row = Math.max(0, n - 1);
        break;
      case 'Enter':
      case 'e':
        if (flat[row] && editable(c)) void beginEdit(flat[row], c);
        else if (flat[row] && e.key === 'Enter') open(flat[row].path);
        break;
      case 'o':
        if (flat[row]) open(flat[row].path, true);
        break;
      case 's':
        sortCol = c;
        sortDir = 1;
        break;
      case 'S':
        sortCol = c;
        sortDir = -1;
        break;
      case '/':
        root?.querySelector<HTMLInputElement>('.iv-search')?.focus();
        break;
      case 'y':
        if (y && flat[row]) {
          const p = flat[row].path;
          void navigator.clipboard?.writeText(`[${flat[row].key ? flat[row].key + ' ' : ''}${flat[row].title}](<${p}>)`).then(() => onflash(tp.issues.linkCopied), () => {});
        } else yPending = true;
        break;
      case 'a':
      case 'n':
        if (!readOnly) oncreate?.('issue');
        break;
      default:
        return;
    }
    e.preventDefault();
    e.stopPropagation();
    root?.querySelector<HTMLElement>(`[data-r="${row}"]`)?.scrollIntoView({ block: 'nearest' });
  }

  function rowIndex(i: Issue): number {
    return flat.indexOf(i);
  }
</script>

{#snippet editor(i: Issue, c: IssueCol)}
  {#if c === 'status'}
    <select data-edit bind:value={draft} onkeydown={onEditKey} onblur={() => void saveEdit()} aria-label={tp.fields.status}>
      {#each statusOptions as s (s)}<option value={s}>{s}</option>{/each}
    </select>
  {:else if c === 'sprint'}
    <select data-edit bind:value={draft} onkeydown={onEditKey} onblur={() => void saveEdit()} aria-label={tp.fields.sprint}>
      <option value="">{tp.issues.backlog}</option>
      {#each sprints as s (s.path)}<option value={s.path}>{s.name ?? nameOf(s.path)}{s.current || store.status?.current === s.path ? ' ' + tp.issues.current : ''}</option>{/each}
      {#if i.sprint && !sprints.some((s) => s.path === i.sprint)}<option value={i.sprint}>{nameOf(i.sprint)}</option>{/if}
    </select>
  {:else if c === 'epic'}
    <select data-edit bind:value={draft} onkeydown={onEditKey} onblur={() => void saveEdit()} aria-label={tp.fields.epic}>
      <option value="">{tp.issues.none}</option>
      {#each epics as x (x.path)}<option value={x.path}>{x.title}</option>{/each}
    </select>
  {:else if c === 'milestone'}
    <select data-edit bind:value={draft} onkeydown={onEditKey} onblur={() => void saveEdit()} aria-label={tp.fields.milestone}>
      <option value="">{tp.issues.none}</option>
      {#each milestones as x (x.path)}<option value={x.path}>{x.title}</option>{/each}
    </select>
  {:else}
    <input
      data-edit
      type={c === 'due' ? 'date' : 'text'}
      inputmode={c === 'est' ? 'decimal' : undefined}
      bind:value={draft}
      onkeydown={onEditKey}
      onblur={() => void saveEdit()}
      aria-label={ISSUE_COLUMNS.find((x) => x.id === c)?.label}
    />
  {/if}
{/snippet}

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<section class="iv" bind:this={root} tabindex="0" onkeydown={onkey} aria-label={tp.issues.label} data-testid="issues-view">
  <div class="iv-bar">
    <div class="ui-seg" role="tablist" aria-label={tp.issues.state}>
      {#each [['open', tp.issues.open], ['closed', tp.issues.closed], ['all', tp.issues.all]] as [v, l] (v)}
        <button type="button" role="tab" aria-selected={q.state === v} class:active={q.state === v} onclick={() => (q = { ...q, state: v as IssueQuery['state'] })}>{l}</button>
      {/each}
    </div>
    <input class="iv-search" type="search" placeholder={tp.issues.filterPh} value={q.text ?? ''} oninput={(e) => (q = { ...q, text: (e.currentTarget as HTMLInputElement).value })} aria-label={tp.issues.filter} />
    <select aria-label={tp.fields.assignee} value={q.assignee ?? ''} onchange={(e) => (q = { ...q, assignee: (e.currentTarget as HTMLSelectElement).value || undefined })}>
      <option value="">{tp.fields.assignee}</option>
      {#each fx.assignees as a (a)}<option value={a}>@{a}</option>{/each}
    </select>
    <select aria-label={tp.fields.epic} value={q.epic ?? ''} onchange={(e) => (q = { ...q, epic: (e.currentTarget as HTMLSelectElement).value || undefined })}>
      <option value="">{tp.fields.epic}</option>
      {#each epics as x (x.path)}<option value={x.path}>{x.title}</option>{/each}
    </select>
    <select aria-label={tp.fields.milestone} value={q.milestone ?? ''} onchange={(e) => (q = { ...q, milestone: (e.currentTarget as HTMLSelectElement).value || undefined })}>
      <option value="">{tp.fields.milestone}</option>
      {#each milestones as x (x.path)}<option value={x.path}>{x.title}</option>{/each}
    </select>
    {#if fx.labels.length}
      <select aria-label={tp.issues.labelField} value={q.label ?? ''} onchange={(e) => (q = { ...q, label: (e.currentTarget as HTMLSelectElement).value || undefined })}>
        <option value="">{tp.issues.labelField}</option>
        {#each fx.labels as l (l)}<option value={l}>#{l}</option>{/each}
      </select>
    {/if}
    <label class="iv-group">
      <span>{tp.issues.group}</span>
      <select bind:value={group} aria-label={tp.issues.groupBy} data-testid="issues-group">
        {#each GROUPS as g (g.id)}<option value={g.id}>{g.label}</option>{/each}
      </select>
    </label>
    <span class="iv-count">{shown.length} · {totalEst} pts</span>
    {#if !readOnly}<button type="button" class="ui-btn sm primary" onclick={() => oncreate?.('issue')} title={tp.issues.newKey}>{tp.issues.new}</button>{/if}
  </div>

  {#if error}<p class="iv-err" role="alert">{error}</p>{/if}

  {#if loaded && !shown.length}
    <p class="iv-empty">{all.length ? tp.issues.noMatch : tp.issues.noneYet}</p>
  {:else if loaded}
    <div class="iv-wrap">
      <table class="iv-table">
        <thead>
          <tr>
            {#each ISSUE_COLUMNS as c (c.id)}
              <th scope="col" aria-sort={sortCol === c.id ? (sortDir === 1 ? 'ascending' : 'descending') : 'none'} class="c-{c.id}">
                <button type="button" onclick={() => sortBy(c.id)}>{c.label}{#if sortCol === c.id}<span class="arrow" aria-hidden="true">{sortDir === 1 ? '↑' : '↓'}</span>{/if}</button>
              </th>
            {/each}
          </tr>
        </thead>
        {#each groups as g (g.key)}
          <tbody>
            {#if group !== 'none'}
              <tr class="g-head"><th colspan={ISSUE_COLUMNS.length} scope="rowgroup">{g.label} <span>{fmt(tp.issues.groupHead, { n: g.issues.length, est: g.est, done: g.done })}</span></th></tr>
            {/if}
            {#each g.issues as i (i.path)}
              {@const r = rowIndex(i)}
              <tr class:sel={r === row} class:flash={flashing.has(i.path)} class:done={i.done} data-r={r} data-item="issue" data-path={i.path} data-done={i.done} data-label={i.key ?? i.title} data-cur={r === row} data-testid="issue-row">
                {#each ISSUE_COLUMNS as c, ci (c.id)}
                  <td
                    class="c-{c.id}"
                    class:focus={r === row && ci === col}
                    onclick={() => { row = r; col = ci; if (c.id === 'key' || c.id === 'title') open(i.path); }}
                    ondblclick={() => void beginEdit(i, c.id)}
                  >
                    {#if editing && editing.path === i.path && editing.col === c.id}
                      {@render editor(i, c.id)}
                    {:else if c.id === 'status'}
                      <span class="pill" class:closed={i.done}>{cellText(i, c.id) || '—'}</span>
                    {:else}
                      {cellText(i, c.id)}
                    {/if}
                  </td>
                {/each}
              </tr>
            {/each}
          </tbody>
        {/each}
      </table>

      <!-- Phone width: cards -->
      <div class="iv-cards">
        {#each groups as g (g.key)}
          {#if group !== 'none'}<h3>{g.label} <span>{fmt(tp.issues.groupHeadShort, { n: g.issues.length, est: g.est })}</span></h3>{/if}
          {#each g.issues as i (i.path)}
            <button type="button" class="card" class:done={i.done} onclick={() => open(i.path)} data-testid="issue-card">
              <span class="k">{i.key ?? ''}</span>
              <span class="t">{i.title}</span>
              <span class="pill" class:closed={i.done}>{cellText(i, 'status') || '—'}</span>
              <span class="meta">{[i.assignee ? '@' + i.assignee : '', i.est ? fmt(tp.issues.pts, { n: i.est }) : '', i.due ? fmt(tp.issues.due, { date: i.due }) : '', i.sprint ? nameOf(i.sprint) : '', i.epic ? nameOf(i.epic) : ''].filter(Boolean).join(' · ')}</span>
            </button>
          {/each}
        {/each}
      </div>
    </div>
    <p class="iv-hint">{tp.issues.hint} {readOnly ? '' : tp.issues.hintEdit + ' '}{tp.issues.hintTail}{readOnly ? '' : ' ' + tp.issues.hintNew}</p>
  {:else if !error}
    <p class="iv-empty">{tp.issues.loading}</p>
  {/if}
</section>

<style>
  tr.flash td { animation: iv-flash 1000ms var(--ease) both; }
  @keyframes iv-flash { 0%, 30% { background: color-mix(in oklch, var(--accent) 18%, transparent); } }
  .iv { display: flex; flex-direction: column; min-height: 0; flex: 1; outline: none; }
  .iv-bar { display: flex; align-items: center; gap: var(--sp-2); padding: var(--sp-2) var(--sp-3); flex-wrap: wrap; border-bottom: 1px solid var(--hairline-soft); }
  .iv-bar select, .iv-search { font: inherit; font-size: var(--text-xs); background: var(--surface-1); color: var(--ink-1); border: 1px solid var(--hairline); border-radius: var(--radius-sm); padding: 3px var(--sp-2); }
  .iv-search { width: 14ch; }
  .iv-group { display: flex; align-items: center; gap: 4px; font-size: var(--text-xs); color: var(--ink-3); }
  .iv-count { flex: 1; text-align: right; font-size: var(--text-xs); color: var(--ink-3); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .iv-err { color: var(--color-warning); font-size: var(--text-sm); margin: var(--sp-2) var(--sp-4) 0; }
  .iv-empty { color: var(--ink-3); font-size: var(--text-sm); text-align: center; margin: var(--sp-6) auto; }
  .iv-hint { font-size: var(--text-xs); color: var(--ink-3); margin: 0; padding: var(--sp-1) var(--sp-3); border-top: 1px solid var(--hairline-soft); }
  .iv-wrap { flex: 1; overflow: auto; min-height: 0; }
  .iv-table { width: 100%; border-collapse: collapse; font-size: var(--text-sm); }
  thead th { position: sticky; top: 0; z-index: 1; background: var(--glass-bg-strong); border-bottom: 1px solid var(--hairline); text-align: left; padding: 0; white-space: nowrap; }
  thead button { font: inherit; font-size: var(--text-xs); font-weight: 600; color: var(--ink-3); background: none; border: 0; padding: var(--sp-2); width: 100%; text-align: left; cursor: pointer; text-transform: uppercase; letter-spacing: 0.04em; }
  thead button:hover { color: var(--ink-1); }
  .arrow { margin-left: 4px; color: var(--accent); }
  td { padding: 6px var(--sp-2); border-bottom: 1px solid var(--hairline-soft); color: var(--ink-1); white-space: nowrap; max-width: 28ch; overflow: hidden; text-overflow: ellipsis; }
  td.c-key { font-family: var(--font-mono, ui-monospace, monospace); font-size: var(--text-xs); color: var(--ink-3); cursor: pointer; }
  td.c-title { cursor: pointer; white-space: normal; min-width: 18ch; }
  td.c-est { text-align: right; font-variant-numeric: tabular-nums; }
  td.c-due { font-variant-numeric: tabular-nums; color: var(--ink-2); }
  tr.sel td { background: var(--tint-active); }
  td.focus { box-shadow: inset 0 0 0 2px var(--ring); }
  tr.done td.c-title { color: var(--ink-3); }
  tr:hover td { background: var(--surface-1); }
  tr.sel:hover td { background: var(--tint-active); }
  .g-head th { text-align: left; padding: var(--sp-3) var(--sp-2) var(--sp-1); font-size: var(--text-xs); font-weight: 600; color: var(--ink-2); text-transform: uppercase; letter-spacing: 0.05em; border-bottom: 1px solid var(--hairline); }
  .g-head span { font-weight: 400; color: var(--ink-3); text-transform: none; letter-spacing: 0; margin-left: var(--sp-2); }
  .pill { display: inline-block; padding: 1px 8px; border-radius: 999px; font-size: var(--text-xs); background: var(--accent-soft); color: var(--accent-ink); }
  .pill.closed { background: color-mix(in oklch, var(--ok) 18%, transparent); color: var(--ink-2); }
  td input, td select { font: inherit; font-size: var(--text-sm); width: 100%; min-width: 10ch; background: var(--surface-0); color: var(--ink-1); border: 1px solid var(--accent-line); border-radius: var(--radius-sm); padding: 2px 4px; }
  .iv-cards { display: none; padding: var(--sp-2) var(--sp-3); flex-direction: column; gap: 6px; }
  .iv-cards h3 { font-size: var(--text-xs); text-transform: uppercase; color: var(--ink-3); margin: var(--sp-2) 0 0; letter-spacing: 0.05em; }
  .iv-cards h3 span { text-transform: none; font-weight: 400; }
  .card { display: grid; grid-template-columns: auto 1fr auto; gap: 2px var(--sp-2); align-items: center; padding: var(--sp-2); border: 1px solid var(--hairline-soft); border-radius: var(--radius-sm); background: var(--surface-1); font: inherit; color: var(--ink-1); text-align: left; cursor: pointer; }
  .card .k { font-size: var(--text-xs); color: var(--ink-3); font-family: var(--font-mono, ui-monospace, monospace); }
  .card .t { font-size: var(--text-sm); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .card.done .t { color: var(--ink-3); }
  .card .meta { grid-column: 1 / -1; font-size: var(--text-xs); color: var(--ink-3); }
  @media (max-width: 720px) {
    .iv-table { display: none; }
    .iv-cards { display: flex; }
    .iv-count { flex-basis: 100%; text-align: left; }
    .iv-hint { display: none; }
  }
</style>
