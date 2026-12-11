<script lang="ts">
  // The issue note view of model 2 (SPEC-PROJECTS-V2 §6.1): the note IS the
  // issue. Its properties header shows type, status, projects (chips), parent,
  // cycle, release, priority, estimate, assignee and dates, with a computed
  // Subissues strip; every edit is ONE `issue.set` through the executor.
  // Keys: j/k field · e / ⏎ edit · i markdown (Nota) · gp the project.
  import { onMount, tick, untrack } from 'svelte';
  import type { NoteViewProps } from '../../lib/note-views.ts';
  import { usePaneNotes } from '../../lib/pane-notes.ts';
  import { books } from '../../lib/books.svelte.ts';
  import { toasts } from '../../lib/toasts.svelte.ts';
  import { renderMarkdown } from '../../lib/markdown.ts';
  import { loadNote } from '../../lib/note-content.ts';
  import { legendWhileFocused } from '../../lib/view-legend.svelte.ts';
  import { fmt, plural } from '../../lib/i18n/core.svelte.ts';
  import t from '../../lib/i18n/catalog/projects2.ts';
  import { ProjectsStore2 } from '../../lib/projects2/store.svelte.ts';
  import type { Row } from '../../lib/projects2/types.ts';
  import Picker, { type PickItem } from './Picker.svelte';
  import LabelSuggest from './LabelSuggest.svelte';
  import { adoptHost } from '../../lib/projects2/adopt-host.svelte.ts';
  import { knownLabels, labelName, labelStyle, labelsDelta, parseTagList, tagsText } from '../../lib/projects2/labels.ts';
  import tp21 from '../../lib/i18n/catalog/p21.ts';
  import NoteIcon from '../NoteIcon.svelte';
  import { issueStyle } from '../../lib/kindstyle.ts';
  import { isStrongTone, toneVar } from '../../lib/tones.ts';
  import { editorSettings } from '../../lib/editor-settings.svelte.ts';
  import TaskProgressBar from './TaskProgressBar.svelte';
  import StageIcon from './StageIcon.svelte';
  import { statsOf, stageColor, stageIcon } from '../../lib/projects2/quadro.svelte.ts';
  import { validateIssueFlow } from '../../lib/ops/flow.ts';
  import { categoryClosed } from '../../lib/ops/projects2-parse.ts';
  import { parseComments } from '../../lib/ops/comments.ts';
  import { panel } from '../../lib/panel.svelte.ts';
  import { renderBlocks, createDocRenderCache, taskMarkerInfo } from '../../lib/markdown.ts';
  import { taskStatuses } from '../../lib/task-statuses.svelte.ts';
  import { applyChanges, statusArgs, statusToast, taskStatusChanges, type StatusChange } from '../../lib/task-status-edit.ts';
  import { mapTaskIndex, panelBodySource } from '../../lib/panel-body.ts';
  import MarkdownView from '../MarkdownView.svelte';
  import PanelDoc, { type PanelRow, type PanelRowKind } from '../panel/PanelDoc.svelte';
  import PanelHead from '../panel/PanelHead.svelte';
  import PanelFlow from '../panel/PanelFlow.svelte';
  import PanelComments from '../panel/PanelComments.svelte';
  import * as api from '../../lib/api.ts';
  import tq from '../../lib/i18n/catalog/quadro.ts';

  const paneNotes = usePaneNotes();
  const p: NoteViewProps = $props();
  const readOnly = $derived(books.isReadOnly(p.vaultID));

  const me = untrack(() => {
    const b = books.bookForVault(p.vaultID);
    return (b && books.accounts.get(books.accountKeyOf(b))?.username) || '';
  });
  // The whole book's rows: the issue's own, its parents' and its children.
  const store = new ProjectsStore2(untrack(() => p.vaultID), 'all', me);
  let fm = $state<Record<string, unknown>>({});
  let body = $state('');
  let root = $state<HTMLElement | null>(null);
  let cur = $state(0);
  let editing = $state<{ id: string; draft: string; error?: string } | null>(null);
  let picker = $state<string | null>(null);
  let input = $state<HTMLInputElement | null>(null);

  const meta = $derived(paneNotes().find((n) => n.id === p.noteID) ?? null);
  // In the floating panel (SPEC-QUADRO-VIVO §11, LUMI-271) the panel IS the
  // note: compact header, properties, the body rendered and interactive,
  // the flow strip, then the comments (PanelDoc: one j/k list of rows).
  const inPanel = $derived(!!p.bodyEditor);
  // The header shows the body's task progress and overdue (§6.2, §7).
  const hdrToday = (() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  })();
  const hdrStats = $derived(body ? statsOf(body, fm.trail, p.vaultID, hdrToday) : null);
  let composing = $state(false);
  let doc = $state<{ focus(): void } | null>(null);
  let comments = $state<{ run(cmd: string, root: string | null): boolean } | null>(null);
  let panelRoot = $state<HTMLElement | null>(null);
  const docCache = createDocRenderCache();
  // The rendered body: no title line, no comment callouts (they close the panel).
  const shownSrc = $derived(inPanel ? panelBodySource(body, parseComments(body).comments) : '');
  const blocks = $derived(inPanel && taskStatuses.rev >= 0 ? renderBlocks(shownSrc, { cache: docCache, taskStatuses: taskStatuses.list(p.vaultID) }) : []);
  const flowList = $derived.by(() => {
    const l = store.model?.reg.statuses ?? [];
    return validateIssueFlow(l) ? l.map(({ step: _s, to: _t, ...x }) => x) : l;
  });
  const row = $derived<Row | null>(store.rows.find((r) => r.path === p.notePath) ?? null);
  const reg = $derived(store.model?.reg ?? null);
  const known = $derived(knownLabels(reg, store.rows));
  const kids = $derived(store.rows.filter((r) => r.parent === p.notePath));
  const title = $derived(String(fm.title ?? p.title ?? ''));
  const html = $derived(renderMarkdown(body.replace(/^\s*#\s[^\n]*\n+/, '')));
  const stem = (x: string): string => (x.split('/').pop() ?? x).replace(/\.md$/, '');
  const nameOf = (path: string | undefined, list: { path: string; title: string }[]): string => (path ? (list.find((x) => x.path === path)?.title ?? stem(path)) : '');

  interface Field {
    id: string;
    label: string;
    kind: 'pick' | 'text';
    value: string;
  }
  const fields = $derived.by((): Field[] => {
    const r = row;
    if (!r || !reg) return [];
    const par = r.parent ? store.rows.find((x) => x.path === r.parent) : null;
    return [
      { id: 'type', label: t.fields.type, kind: 'pick', value: reg.type(r.type)?.name ?? r.type },
      { id: 'status', label: t.fields.status, kind: 'pick', value: reg.status(r.status)?.name ?? r.status },
      { id: 'projects', label: t.fields.projects, kind: 'pick', value: r.projects.map((x) => nameOf(x, store.projects)).join(', ') },
      { id: 'parent', label: t.fields.parent, kind: 'pick', value: par ? `${par.key} ${par.title}` : '' },
      { id: 'cycle', label: t.fields.cycle, kind: 'pick', value: nameOf(r.cycle, store.cycles) },
      { id: 'release', label: t.fields.release, kind: 'pick', value: nameOf(r.release, store.releases) },
      { id: 'priority', label: t.fields.priority, kind: 'text', value: r.priority ?? '' },
      { id: 'est', label: t.fields.est, kind: 'text', value: r.est != null ? String(r.est) : '' },
      { id: 'assignee', label: t.fields.assignee, kind: 'text', value: r.assignee ?? '' },
      { id: 'start', label: t.fields.start, kind: 'text', value: r.start ?? '' },
      { id: 'due', label: t.fields.due, kind: 'text', value: r.due ?? '' },
      { id: 'labels', label: tp21.tags.title, kind: 'text', value: tagsText(r.labels ?? []) },
    ];
  });

  async function reload(fresh = false): Promise<void> {
    try {
      if (fresh) {
        const c = await api.getNoteContent(p.vaultID, p.noteID);
        fm = (c.frontmatter as Record<string, unknown> | null) ?? {};
        body = c.body ?? '';
        return;
      }
      const r = await loadNote(p.vaultID, p.noteID);
      fm = (r.content.frontmatter as Record<string, unknown> | null) ?? {};
      body = r.content.body ?? '';
    } catch {
      /* offline */
    }
  }
  onMount(() => {
    void reload();
    void store.init();
    if (p.active) void tick().then(() => (root ?? panelRoot)?.focus({ preventScroll: true }));
  });
  let seenAt = untrack(() => meta?.updated_at);
  $effect(() => {
    const at = meta?.updated_at;
    if (at && at !== seenAt) {
      seenAt = at;
      void reload();
      void store.reload();
    }
  });

  function refocus(): void {
    (root ?? panelRoot)?.focus({ preventScroll: true });
  }

  function start(i: number): void {
    if (readOnly) return void toasts.push(t.issue.readOnly, 'warn');
    const f = fields[i];
    if (!f || !row) return;
    cur = i;
    if (f.kind === 'pick') picker = f.id;
    else {
      editing = { id: f.id, draft: f.value };
      void tick().then(() => input?.focus());
    }
  }

  function commit(): void {
    const e = editing;
    if (!e || !row) return;
    const s = e.draft.trim();
    if (e.id === 'labels') {
      editing = null;
      const d = labelsDelta(row.labels ?? [], parseTagList(s, reg));
      if (d.add.length || d.remove.length) void store.setMany([row], 'labels', d, tp21.tags.updated).then(() => refocus());
      else refocus();
      return;
    }
    let value: unknown = s === '' ? null : s;
    if (e.id === 'est' && s !== '') {
      const n = Number(s.replace(',', '.'));
      if (!Number.isFinite(n) || n < 0 || n > 1000) return void (e.error = t.issue.errEst);
      value = n;
    }
    if ((e.id === 'start' || e.id === 'due') && s !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(s)) return void (e.error = t.issue.errDate);
    if (e.id === 'priority' && s !== '' && !/^p[0-3]$/.test(s)) return void (e.error = t.issue.errPriority);
    if (e.id === 'assignee' && typeof value === 'string') value = value.replace(/^@/, '');
    editing = null;
    void store.setMany([row], e.id, value, fmt(t.issue.updated, { field: fields.find((f) => f.id === e.id)?.label ?? e.id })).then(() => refocus());
  }

  const pk = $derived.by((): { title: string; items: PickItem[]; multi?: boolean; checked?: string[]; current?: string } | null => {
    if (!picker || !row || !reg) return null;
    switch (picker) {
      case 'type':
        return { title: t.picker.type, items: [...reg.types].sort((a, b) => a.level - b.level).map((x) => ({ id: x.id, label: x.name, hint: 'L' + x.level })), current: reg.type(row.type)?.id };
      case 'status':
        return { title: t.picker.status, items: reg.statuses.map((s) => ({ id: s.id, label: s.name, cat: s.category })), current: reg.status(row.status)?.id };
      case 'projects':
        return { title: t.picker.projects, multi: true, items: store.projectChoices().map((x) => ({ id: x.path, label: x.title })), checked: row.projects };
      case 'parent': {
        const lvl = reg.level(row.type).level;
        return { title: t.picker.parent, items: [{ id: '', label: t.issue.none }, ...store.rows.filter((x) => x.path !== row.path && reg.level(x.type).level < lvl).map((x) => ({ id: x.key || x.path, label: `${x.key} ${x.title}` }))], current: '' };
      }
      case 'cycle':
        return { title: t.picker.cycle, items: [{ id: '', label: t.picker.noCycle }, ...store.cycleChoices().map((c) => ({ id: c.path, label: c.title }))], current: row.cycle ?? '' };
      default:
        return { title: t.picker.release, items: [{ id: '', label: t.picker.noRelease }, ...store.releaseChoices().map((c) => ({ id: c.path, label: c.title }))], current: row.release ?? '' };
    }
  });

  function close(): void {
    picker = null;
    void tick().then(() => refocus());
  }

  function picked(id: string): void {
    const f = picker;
    close();
    if (!f || !row) return;
    const lbl = fmt(t.issue.updated, { field: fields.find((x) => x.id === f)?.label ?? f });
    void store.setMany([row], f, id === '' ? null : id, lbl);
  }

  function projectsPicked(ids: string[]): void {
    close();
    if (!row) return;
    if (!ids.length) return void toasts.push(t.picker.needOne, 'warn');
    const had = new Set(row.projects);
    const add = ids.filter((x) => !had.has(x));
    const remove = [...had].filter((x) => !ids.includes(x));
    if (add.length || remove.length) void store.setMany([row], 'projects', { add, remove }, fmt(t.issue.updated, { field: t.fields.projects }));
  }

  function release(): void {
    adoptHost.open({ vaultID: p.vaultID, notePath: p.notePath, noteID: p.noteID, mode: 'release', ondone: () => void store.reload() });
  }

  /** One task write on this issue (`task.setStatus`), journaled: `u` undoes it,
   *  and the follow rule rides in the same changeset (§8.3). */
  async function taskWrite(args: Record<string, unknown>, label: string): Promise<void> {
    if (readOnly) return void toasts.push(t.issue.readOnly, 'warn');
    let follow: { to?: string; trigger?: string } | null = null;
    const ok = await store.mutate({
      calls: [{ op: 'task.setStatus', note: p.noteID, args }],
      label,
      onResult: (res, rows) => {
        follow = ((res as { follow?: { to?: string; trigger?: string } } | null)?.follow ?? null);
        return rows;
      },
    });
    const f = follow as { to?: string; trigger?: string } | null;
    if (ok && f?.to) {
      const rule = f.trigger === 'all_done' ? tq.tasks.ruleAllDone : f.trigger === 'reopened' ? tq.tasks.ruleReopened : tq.tasks.ruleStarted;
      toasts.push(fmt(tq.tasks.rule, { rule, to: reg?.status(f.to)?.name ?? f.to }), 'info');
    }
    void reload(true);
  }

  async function recurWrite(calls: { op: 'date.set'; args: Record<string, unknown> }[]): Promise<void> {
    if (readOnly) return void toasts.push(t.issue.readOnly, 'warn');
    await store.mutate({ calls: calls.map((c) => ({ ...c, note: p.noteID })), label: tq.recur.title });
    void reload(true);
  }

  // ---- the body's tasks, directly interactive (LUMI-271) ----------------------
  /** A rendered task's change: painted at once, written as one journaled
   *  `task.setStatus` (`u` undoes it; the follow rule rides along, §8.3). */
  async function toggleBodyTask(i: number, change: StatusChange = { cycle: true }): Promise<void> {
    if (readOnly) return void toasts.push(t.issue.readOnly, 'warn');
    const full = body;
    const fi = mapTaskIndex(shownSrc, full, i);
    const set = taskStatuses.set(p.vaultID);
    const local = fi >= 0 ? taskStatusChanges(full, fi, change, set) : null;
    if (!local || !local.changes.length) return;
    body = applyChanges(full, local.changes);
    const { taskStatusCallAt } = await import('../../lib/ops/tasks.ts');
    // A click goes out as the explicit next symbol (a retry stays idempotent).
    const call = taskStatusCallAt(full, local.marker.box, change.cycle ? { symbol: set.of(local.marker.symbol).next } : statusArgs(change));
    if (!call) return void (body = full);
    await taskWrite(call.args as unknown as Record<string, unknown>, statusToast(body[local.marker.box] ?? '', set));
  }

  /** `X`: cancel the task, or reopen a cancelled one (§9.2). */
  function cancelBodyTask(i: number): void {
    const fi = mapTaskIndex(shownSrc, body, i);
    const mk = fi >= 0 ? taskMarkerInfo(body)[fi] : null;
    if (!mk) return;
    const set = taskStatuses.set(p.vaultID);
    const list = taskStatuses.list(p.vaultID);
    const symbol = set.of(mk.symbol).type === 'CANCELLED' ? (list.find((x) => x.type === 'TODO')?.symbol ?? ' ') : (list.find((x) => x.type === 'CANCELLED')?.symbol ?? '-');
    void toggleBodyTask(i, { symbol });
  }

  /** `Space t r` (§9.3): the recurrence editor on a body task. */
  async function recurBodyTask(i: number, anchor: HTMLElement | null): Promise<void> {
    if (readOnly) return void toasts.push(t.issue.readOnly, 'warn');
    const full = body;
    const fi = mapTaskIndex(shownSrc, full, i);
    const mk = taskMarkerInfo(full)[fi];
    if (!mk) return;
    const [{ openRecurrenceEditor }, { lineDates, planRecurrence }, { taskStatusCallAt }] = await Promise.all([import('../../lib/recurrence/open.ts'), import('../../lib/recurrence/task-write.ts'), import('../../lib/ops/tasks.ts')]);
    const addr = taskStatusCallAt(full, mk.box, {})?.args.task;
    if (!addr) return;
    const line = full.slice(full.lastIndexOf('\n', mk.box) + 1).split('\n')[0] ?? '';
    const cur = lineDates(line);
    const r = await openRecurrenceEditor({ current: cur.current, due: cur.due, today: hdrToday, anchor });
    if (!r) return;
    const plan = planRecurrence(full, addr, r, { task_statuses: taskStatuses.ctx(p.vaultID) });
    if (!plan) return void toasts.push(tq.tasks.failed, 'warn');
    await recurWrite(plan.calls);
  }

  /** The panel's row-scoped commands (SPEC-QUADRO-VIVO §12, E18). */
  function panelCommand(cmd: string, r: PanelRow | null): boolean {
    const kind = r?.kind ?? 'field';
    switch (cmd) {
      case 'task.cycle':
        if (kind !== 'task' || !r) return false;
        void toggleBodyTask(r.index, { cycle: true });
        return true;
      case 'task.cancel':
        if (kind !== 'task' || !r) return false;
        cancelBodyTask(r.index);
        return true;
      case 'task.recurrence.edit':
        if (kind !== 'task' || !r) return false;
        void recurBodyTask(r.index, r.el);
        return true;
      case 'comment.new':
        return !!comments?.run('comment.new', null);
      case 'comment.resolve.toggle':
      case 'comment.reply':
      case 'comment.expand':
        return kind === 'comment' && !!r && !!comments?.run(cmd, r.id.replace(/^c:/, ''));
      case 'project.item.toggle': {
        if (kind !== 'field' || !row || !reg) return kind !== 'field';
        const closing = !categoryClosed(row.category);
        const s2 = closing ? reg.firstOf('done') : reg.firstOf('todo');
        if (s2) void store.setMany([row], 'status', s2.id, fmt(t.issue.updated, { field: t.fields.status }));
        return true;
      }
      case 'issue.release': {
        const i = fields.findIndex((f) => f.id === 'release');
        if (i >= 0) start(i);
        return true;
      }
      case 'history.undo':
        void store.undo().then(() => reload(true));
        return true;
      case 'history.redo':
        void store.redo().then(() => reload(true));
        return true;
      case 'project.item.edit': {
        if (kind === 'field' && r) {
          const i = fields.findIndex((f) => f.id === r.id);
          if (i >= 0) return start(i), true;
          return false;
        }
        if (kind === 'task' || kind === 'flow' || !r) return p.onsource?.(), true;
        return false;
      }
    }
    return false;
  }

  function panelUnhandled(e: KeyboardEvent): void {
    if (e.key === 'c' && !e.ctrlKey && !e.metaKey && !e.altKey && !composing) {
      const i = fields.findIndex((f) => f.id === 'cycle');
      if (i >= 0) {
        e.preventDefault();
        e.stopPropagation();
        start(i);
      }
      return;
    }
    if (e.key === 'i' && !e.ctrlKey && !e.metaKey && !e.altKey && !composing) {
      e.preventDefault();
      e.stopPropagation();
      p.onsource?.();
    }
  }

  function panelLegend(kind: PanelRowKind): { mode: string; items: { keys: string; label: string }[] } {
    const k = tq.keys;
    if (composing) return { mode: k.composerMode, items: [{ keys: '⌘⏎', label: k.send }, { keys: 'Esc', label: k.leave }] };
    const rowKeys =
      kind === 'task' ? [{ keys: 'x', label: k.status }, { keys: 'X', label: k.cancel }, { keys: '␣tr', label: k.repeat }]
      : kind === 'comment' ? [{ keys: 'x', label: k.resolve }, { keys: 'r', label: k.reply }, { keys: '⏎', label: k.expand }]
      : kind === 'note' || kind === 'action' ? [{ keys: '⏎', label: k.open }]
      : kind === 'flow' ? [{ keys: 'x ⏎', label: k.move }]
      : [{ keys: 'e', label: k.edit }, { keys: 'x', label: k.done }];
    return { mode: k.panelMode, items: [{ keys: 'j k', label: k.row }, ...rowKeys, { keys: 'i', label: k.text }, { keys: kind === 'field' ? 'C' : 'c', label: k.comment }, { keys: 'J K', label: k.jump }, { keys: 'u', label: k.undo }, { keys: 'Tab', label: k.panel }, { keys: 'Esc', label: k.close }] };
  }

  let gPending = false;
  function onkey(e: KeyboardEvent): void {
    if (e.defaultPrevented || picker || editing) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if ((e.target as HTMLElement).closest('input, select, textarea, a[href], .ip-body')) return;
    const g = gPending;
    gPending = false;
    switch (e.key) {
      case 'j':
        cur = Math.min(fields.length - 1, cur + 1);
        break;
      case 'k':
        cur = Math.max(0, cur - 1);
        break;
      case 'e':
      case 'Enter':
        start(cur);
        break;
      case 'g':
        gPending = true;
        break;
      case 'p':
        if (!g) return;
        openPath(row?.projects[0]);
        break;
      case 'i':
        p.onsource?.();
        break;
      default:
        return;
    }
    e.preventDefault();
  }

  function openPath(path: string | undefined): void {
    const id = path ? paneNotes().find((n) => n.path === path)?.id : null;
    if (id) p.opennote?.(id, false);
  }

  function bodyClick(e: MouseEvent): void {
    const a = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[href]');
    if (!a) return;
    e.preventDefault();
    p.onlink?.(a.getAttribute('href') ?? '', e);
  }

  const legend = { mode: t.issue.legendMode, items: [{ keys: 'j k', label: t.issue.fieldsKey }, { keys: 'e ⏎', label: t.issue.edit }, { keys: 'gp', label: t.issue.openProject }, { keys: 'i', label: t.issue.markdown }] };
  /** The properties always shown as chips; the rest fold behind `+N` (§11). */
  const MAIN = ['status', 'type', 'priority', 'assignee', 'projects'];
  const propOrder = $derived([...MAIN.map((id) => fields.find((f) => f.id === id)).filter((f): f is Field => !!f), ...fields.filter((f) => !MAIN.includes(f.id))]);
  /** A flow target's row (`x` / `Enter`): one status write, checked against the policy. */
  function moveTo(to: string): void {
    if (readOnly) return void toasts.push(t.issue.readOnly, 'warn');
    if (!row || row.status === to) return;
    void store.setMany([row], 'status', to, fmt(t.issue.updated, { field: t.fields.status })).then(() => reload(true));
  }
</script>

{#snippet fieldGrid(rows: boolean)}
  <dl class="ip-props" class:compact={rows} aria-label={t.issue.fieldsKey}>
    {#each fields as f, i (f.id)}
      <div class="ip-f" class:cur={!rows && i === cur} data-prow={rows ? 'field' : undefined} data-prow-id={rows ? f.id : undefined}>
        <dt>{f.label}</dt>
        <dd>
          {#if editing?.id === f.id}
            <input bind:this={input} bind:value={editing.draft} type="text" aria-label={f.label} placeholder={f.id === 'labels' ? tp21.tags.edit : undefined} onkeydown={(e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); commit(); } else if (e.key === 'Escape') { e.preventDefault(); editing = null; refocus(); } }} />
            {#if f.id === 'labels'}<LabelSuggest {input} {known} {reg} onapply={(x) => { if (editing) editing.draft = x; }} />{/if}
            {#if editing.error}<span class="ip-ferr" role="alert">{editing.error}</span>{/if}
          {:else}
            <button type="button" onclick={() => { cur = i; start(i); }} tabindex="-1">
              {#if f.id === 'projects' && row}{#each row.projects as pp (pp)}<span class="chip">{nameOf(pp, store.projects)}</span>{/each}{#if !row.projects.length}<span class="none">{t.issue.none}</span>{/if}
              {:else if f.id === 'labels' && row}{#each row.labels ?? [] as l (l)}<span class="chip tag" style={labelStyle(reg, l)} data-testid="issue-tag">#{labelName(reg, l)}</span>{/each}{#if !row.labels?.length}<span class="none">{tp21.tags.none}</span>{/if}
              {:else if f.value}{f.value}{:else}<span class="none">{t.issue.none}</span>{/if}
            </button>
          {/if}
        </dd>
      </div>
    {/each}
  </dl>
{/snippet}

{#snippet kidsList(rows: boolean)}
  {#if kids.length}
    <section class="ip-kids" aria-label={t.issue.subissues}>
      <h2>{t.issue.subissues} <span>{fmt(t.issue.progress, { done: kids.filter((k) => k.category === 'done').length, leaves: kids.length })}</span></h2>
      <ul>{#each kids as k (k.path)}<li><button type="button" data-prow={rows ? 'note' : undefined} data-prow-id={rows ? k.path : undefined} onclick={() => openPath(k.path)}><span class="kk">{k.key}</span> {k.title} <span class="ks" data-cat={k.category}>{reg?.status(k.status)?.name ?? k.status}</span></button></li>{/each}</ul>
    </section>
  {/if}
{/snippet}

{#if inPanel}
  <div class="ip-panel">
    <PanelDoc
      bind:this={doc}
      bind:root={panelRoot}
      testid="issue2-view"
      railable
      hidden={fields.filter((f) => !MAIN.includes(f.id)).length}
      label={`${fmt(t.issue.aria, { key: row?.key ?? '' })} ${title}`}
      composing={composing}
      today={hdrToday}
      legend={panelLegend}
      oncommand={panelCommand}
      onunhandled={panelUnhandled}
    >
      {#snippet head()}
        {@const ts = row ? issueStyle(row.type, reg?.types) : null}
        {@const st = row && reg ? (reg.status(row.status) ?? null) : null}
        <PanelHead kicker={p.panelKicker ?? tq.panel.kicker} {title} key={row?.key ?? ''} done={hdrStats?.tasks.done ?? 0} doing={hdrStats?.tasks.doing ?? 0} todo={hdrStats?.tasks.todo ?? 0} late={hdrStats?.tasks.late ?? 0} canceled={hdrStats?.tasks.canceled ?? 0}>
          {#snippet icon()}{#if ts}<span title={reg?.type(row!.type)?.name ?? row!.type} data-testid="issue-type-chip"><NoteIcon kind={ts.icon} size={15} tone={ts.tone} dash={!!ts.unregistered} /></span>{/if}{/snippet}
          {#snippet chips()}{#if st}<span class="ip-stage" style="--tone: {stageColor(st)}" data-testid="issue-status-chip"><StageIcon icon={stageIcon(st)} size={11} />{st.name}</span>{/if}{/snippet}
          {#snippet controls()}
            {#if p.onsource && !readOnly}<button type="button" class="ui-btn ghost sm icon" onclick={() => p.onsource?.()} aria-label={tq.panel.edit} title={tq.panel.editTitle} data-testid="panel-edit-body">
              <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M3 13l.6-2.6L10.8 3.2a1.4 1.4 0 0 1 2 2L5.6 12.4z M9.8 4.2l2 2" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" /></svg>
            </button>{/if}
            {#if p.paneControls}{@render p.paneControls()}{/if}
          {/snippet}
        </PanelHead>
      {/snippet}
      {#snippet props(all: boolean)}
        {#if store.error && !row}<p class="ip-err" role="alert">{store.error}</p>{/if}
        {#if !fields.length && store.loading}<p class="ip-load" aria-busy="true">{t.issue.loading}</p>{/if}
        {#each propOrder as f (f.id)}
          {@const i = fields.indexOf(f)}
          {#if all || MAIN.includes(f.id)}
            <span class="pchip" class:empty={!f.value} data-prow="field" data-prow-id={f.id} data-testid="issue-prop">
              {#if editing?.id === f.id}
                <span class="pl">{f.label}</span>
                <input bind:this={input} bind:value={editing.draft} type="text" aria-label={f.label} placeholder={f.id === 'labels' ? tp21.tags.edit : undefined} onkeydown={(e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); commit(); } else if (e.key === 'Escape') { e.preventDefault(); editing = null; refocus(); } }} />
                {#if f.id === 'labels'}<LabelSuggest {input} {known} {reg} onapply={(x) => { if (editing) editing.draft = x; }} />{/if}
                {#if editing.error}<span class="ip-ferr" role="alert">{editing.error}</span>{/if}
              {:else}
                <button type="button" tabindex="-1" onclick={() => { cur = i; start(i); }} title={f.label}>
                  <span class="pl">{f.label}</span>
                  {#if f.id === 'projects' && row}{#each row.projects as pp, k (pp)}{#if k}, {/if}{nameOf(pp, store.projects)}{/each}{#if !row.projects.length}<span class="none">{t.issue.none}</span>{/if}
                  {:else if f.id === 'labels' && row}{#each row.labels ?? [] as l (l)}<span class="tag" style={labelStyle(reg, l)} data-testid="issue-tag">#{labelName(reg, l)}</span>{/each}{#if !row.labels?.length}<span class="none">{tp21.tags.none}</span>{/if}
                  {:else if f.id === 'assignee' && f.value}@{f.value.replace(/^@/, '')}
                  {:else if f.value}{f.value}{:else}<span class="none">{t.issue.none}</span>{/if}
                </button>
              {/if}
            </span>
          {/if}
        {/each}
        {#if all && row && !readOnly}<button type="button" class="ip-release" data-prow="action" data-prow-id="release" onclick={release} title={tp21.release.buttonTitle} data-testid="issue-release">{tp21.release.button}</button>{/if}
      {/snippet}
      {#snippet main()}
        {@const Editor = p.bodyEditor!}
        <Editor vaultID={p.vaultID} noteID={p.noteID} {body} {readOnly} onlink={p.onlink} reading={readingView} onleave={() => void reload(true)} />
      {/snippet}
      {#snippet after()}
        {@render kidsList(true)}
        {#if row}<PanelFlow status={row.status} {reg} {flowList} trail={fm.trail} {readOnly} onmove={moveTo} />{/if}
      {/snippet}
      {#snippet tail()}
        <PanelComments bind:this={comments} vaultID={p.vaultID} noteID={p.noteID} {body} {me} {readOnly} compose={panel.compose} trail={fm.trail} {reg} {flowList} onchanged={() => void reload(true)} oncomposer={(on) => (composing = on)} />
      {/snippet}
    </PanelDoc>
    {#if picker && pk}
      <Picker title={pk.title} items={pk.items} multi={pk.multi} checked={pk.checked} current={pk.current} onpick={picked} onconfirm={projectsPicked} onclose={close} />
    {/if}
  </div>
{:else}
<!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_no_noninteractive_tabindex -->
<section class="ip" data-space-leader bind:this={root} tabindex="0" onkeydown={onkey} use:legendWhileFocused={legend} aria-label={`${fmt(t.issue.aria, { key: row?.key ?? '' })} ${title}`} data-testid="issue2-view">
  <header class="ip-bar">
    {#if row}
      <!-- Type icon + chip (SPEC-CORES-TIPOS §5.3); the key stays ink. -->
      {@const ts = issueStyle(row.type, reg?.types)}
      {@const filled = isStrongTone(ts.tone) && editorSettings.value.kindTones ? toneVar(ts.tone) : null}
      <span class="ip-type" class:filled={!!filled} style={filled ? `--chip: ${filled}` : undefined} data-testid="issue-type-chip"><NoteIcon kind={ts.icon} size={12} tone={filled ? null : ts.tone} dash={!!ts.unregistered} />{reg?.type(row.type)?.name ?? row.type}</span>
      <span class="ip-key">{row.key}</span>
    {/if}
    <span class="ip-sp"></span>
    {#if row && !readOnly}<button type="button" class="ui-btn ghost sm" onclick={release} title={tp21.release.buttonTitle} data-testid="issue-release">{tp21.release.button}</button>{/if}
    {#if p.onsource}<button type="button" class="ui-btn ghost sm" onclick={() => p.onsource?.()} title={t.issue.editMarkdown}>{t.issue.note}</button>{/if}
    {#if p.paneControls}{@render p.paneControls()}{/if}
  </header>
  <div class="ip-scroll">
    <article class="ip-page">
      <h1 class="ip-title">{title}</h1>
      {#if hdrStats && hdrStats.tasks.done + hdrStats.tasks.doing + hdrStats.tasks.todo > 0}
        <div class="ip-progress" data-testid="issue-progress">
          <TaskProgressBar done={hdrStats.tasks.done} doing={hdrStats.tasks.doing} todo={hdrStats.tasks.todo} canceled={hdrStats.tasks.canceled} full />
          {#if hdrStats.tasks.late}<span class="ip-late">⚠ {plural(tq.progress.lateHeader, hdrStats.tasks.late)}</span>{/if}
        </div>
      {/if}
      {#if store.error && !row}<p class="ip-err" role="alert">{store.error}</p>{/if}
      {#if fields.length}
        {@render fieldGrid(false)}
      {:else if store.loading}
        <p class="ip-load" aria-busy="true">{t.issue.loading}</p>
      {/if}
      {@render kidsList(false)}
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
      <div class="ip-body rendered lumi-prose" onclick={bodyClick}>{@html html}</div>
    </article>
  </div>
  {#if picker && pk}
    <Picker title={pk.title} items={pk.items} multi={pk.multi} checked={pk.checked} current={pk.current} onpick={picked} onconfirm={projectsPicked} onclose={close} />
  {/if}
</section>
{/if}

{#snippet readingView()}
  {#if shownSrc.trim()}
    <div class="ip-pbody lumi-prose">
      <MarkdownView {blocks} source={shownSrc} rise={false} compactEmbeds statusSet={taskStatuses.set(p.vaultID)} onlink={p.onlink} ontoggletask={readOnly ? undefined : (i, c) => void toggleBodyTask(i, c)} ontaskrecurrence={readOnly ? undefined : (i, box) => void recurBodyTask(i, box)} />
    </div>
  {:else}
    <p class="ip-empty">{tq.panel.emptyBody}</p>
  {/if}
{/snippet}

<style>
  .ip-type { display: inline-flex; align-items: center; gap: 4px; font-size: 11px; color: var(--ink-2, var(--ink-1)); white-space: nowrap; }
  .ip-type.filled { padding: 0 6px; border-radius: 8px; background: var(--chip); color: var(--color-background); font-weight: 600; }
  .ip { display: flex; flex-direction: column; height: 100%; min-height: 0; outline: none; background: var(--surface-0); position: relative; }
  .ip-bar { display: flex; align-items: center; gap: var(--sp-2); min-height: 36px; padding: 3px 8px 3px 14px; box-sizing: border-box; border-bottom: 1px solid var(--hairline); font-size: var(--text-sm); }
  .ip-key { font-family: var(--font-mono); font-size: var(--text-xs); color: var(--accent-ink, var(--accent)); background: var(--accent-wash); border-radius: 5px; padding: 1px 6px; }
  .ip-sp { flex: 1; }
  .ip-scroll { flex: 1; min-height: 0; overflow: auto; padding: var(--sp-5) clamp(var(--sp-4), 3vw, var(--sp-6)) var(--sp-7); }
  .ip-page { max-width: calc(var(--md-measure) + 2px); margin: 0 auto; }
  .ip-progress { display: flex; flex-direction: column; gap: 4px; max-width: 420px; margin: 0 0 var(--sp-3); }
  .ip-late { font: 11px var(--font-mono); color: var(--color-warning); }
  .ip-panel { position: relative; height: 100%; min-height: 0; background: var(--surface-1, var(--surface-0)); }
  .ip-stage { display: inline-flex; gap: 5px; align-items: center; color: var(--tone); padding: 1px 8px 1px 6px; border-radius: 999px; background: color-mix(in oklch, var(--tone) 12%, transparent); font-size: 11.5px; white-space: nowrap; }
  .pchip { display: inline-flex; align-items: center; gap: 6px; max-width: 100%; min-height: 24px; padding: 1px 6px; border-radius: 6px; font-size: 13px; color: var(--ink-1, var(--color-text)); }
  .pchip.empty { color: var(--ink-3); }
  .pchip button { all: unset; cursor: pointer; display: inline-flex; align-items: center; gap: 5px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .pchip .pl { color: var(--ink-3); }
  .pchip .tag { color: var(--tag, var(--ink-2)); }
  .pchip input { all: unset; min-width: 9ch; border-bottom: 1px solid var(--accent); font-size: 13px; }
  .ip-props.compact { grid-template-columns: 1fr 1fr; gap: 0 var(--sp-3); margin: 0; padding: 0; border: 0; }
  .ip-props.compact .ip-f { min-height: 24px; padding: 2px 6px; }
  .ip-props.compact dt { width: 8ch; }
  .ip-release { all: unset; cursor: pointer; display: inline-block; margin: 0; padding: 2px 6px; border-radius: 6px; font-size: var(--text-xs); color: var(--ink-3); }
  .ip-release:hover { color: var(--accent); }
  .ip-pbody { font-size: 14px; }
  /* Panel scale: the body's headings stay modest (calm, §11). */
  .ip-pbody :global(:is(h1, h2, h3, h4, h5, h6)) { color: var(--ink-1, var(--color-text)); border-bottom: 0; padding-bottom: 0; }
  .ip-pbody :global(:is(h1, h2, h3, h4, h5, h6))::after { display: none; }
  .ip-pbody :global(:is(h1, h2)) { font-size: 1.14em; line-height: 1.3; margin: 0.9em 0 0.35em; letter-spacing: -0.006em; }
  .ip-pbody :global(:is(h3, h4, h5, h6)) { font-size: 1.02em; line-height: 1.3; margin: 0.8em 0 0.3em; }
  :global(.side-panel.zoomed) .ip-pbody { font-size: 15px; }
  .ip-pbody :global(.md-body > .md-b:first-child > :first-child) { margin-top: 0; }
  .ip-empty { margin: 0; color: var(--ink-3); font-size: var(--text-xs); }
  .ip-title { margin: 0 0 var(--sp-3); font-size: 2.05em; line-height: 1.12; font-weight: 720; letter-spacing: -0.028em; color: var(--md-heading); text-wrap: balance; }
  .ip-props { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 2px var(--sp-4); margin: 0 0 var(--sp-4); padding-bottom: var(--sp-3); border-bottom: 1px solid var(--hairline); }
  .ip-f { position: relative; display: flex; align-items: baseline; gap: 8px; padding: 3px 6px; border-radius: var(--radius); min-height: 26px; }
  .ip-f.cur { background: var(--accent-wash); box-shadow: inset 2px 0 0 var(--accent); }
  dt { width: 9ch; flex: none; font-size: var(--text-xs); color: var(--ink-3); }
  dd { margin: 0; min-width: 0; font-size: var(--text-sm); }
  dd button { all: unset; cursor: pointer; display: inline-flex; flex-wrap: wrap; gap: 4px; max-width: 100%; }
  dd button:focus-visible { box-shadow: var(--focus-ring); border-radius: 4px; }
  dd input { all: unset; border-bottom: 1px solid var(--accent); width: 100%; font-size: var(--text-sm); }
  .none { color: var(--ink-3); }
  .chip.tag { color: var(--tag, var(--ink-2)); background: color-mix(in oklch, var(--tag, var(--ink-3)) 14%, transparent); }
  .chip { font-size: 11px; padding: 0 6px; border-radius: 8px; background: var(--surface-2); color: var(--ink-2); }
  .ip-ferr, .ip-err { color: var(--color-warning); font-size: var(--text-xs); }
  .ip-load { color: var(--ink-3); font-size: var(--text-sm); }
  .ip-kids { margin: 0 0 var(--sp-4); }
  .ip-kids h2 { margin: 0 0 4px; font-size: 12.5px; color: var(--ink-3); font-weight: 500; }
  .ip-kids h2 span { margin-left: 6px; }
  .ip-kids ul { list-style: none; margin: 0; padding: 0; }
  .ip-kids li button { all: unset; cursor: pointer; display: flex; gap: 8px; padding: 3px 4px; font-size: var(--text-sm); width: 100%; box-sizing: border-box; border-radius: var(--radius); }
  .ip-kids li button:hover, .ip-kids li button:focus-visible { background: var(--surface-2); }
  .kk { font-family: var(--font-mono); font-size: 11px; color: var(--ink-3); }
  .ks { margin-left: auto; font-size: 11px; color: var(--ink-3); }
  .ip-body { outline: none; }
</style>
