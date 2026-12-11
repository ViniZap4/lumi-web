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
  import { adoptHost } from '../../lib/projects2/adopt-host.svelte.ts';
  import { knownLabels, labelName, labelStyle, labelsDelta, toneColor } from '../../lib/projects2/labels.ts';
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
  import tpr from '../../lib/i18n/catalog/props.ts';
  import { ISSUE_FIELDS, asList, isoDateTime, noteRef, propResolve, propWriteValue, type PropDesc } from '../../lib/props/types.ts';
  import { META_KEYS, userPropKey } from '../../lib/ops/meta.ts';
  import { bookMembers, propSchema } from '../../lib/props/sources.ts';
  import { issueProps, propsContext, propsLayout } from '../../lib/props/placement.svelte.ts';
  import { shortDayLabel } from '../../lib/date-chips.ts';
  import { kinds } from '../../lib/kind-index.svelte.ts';
  import type { PanelRow as _PR } from '../panel/PanelDoc.svelte';
  import type { PropSuggestion } from '../props/PropEditor.svelte';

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
  /** The open typed editor (SPEC-PROPRIEDADES): a field, the add-property
   *  key box (`adding`) or a key just added (`fresh`). */
  let editing = $state<{ id: string; anchor: HTMLElement | null; adding?: boolean; fresh?: boolean } | null>(null);
  let Editor = $state<typeof import('../props/PropEditor.svelte').default | null>(null);
  let schema = $state<Record<string, unknown>>({});
  let members = $state<{ username: string; name: string }[]>([]);
  let bookTags = $state<string[]>([]);
  let bookKeys = $state<string[]>([]);

  // A pane at least 1100 px wide is a whole note: the device's placement
  // applies (rail by default); narrower panes keep the properties on top
  // (SPEC-QUADRO-VIVO §11). `Space v p` hides / shows them.
  let paneWidth = $state(0);
  const paneLayout = $derived(propsLayout(propsContext({ inPanel: false, zoomed: false, width: paneWidth }), issueProps.place, issueProps.shown, true));
  let chord = '';
  let chordAt = 0;
  /** `Space v p` in the pane (the shell still sees Space as its leader). */
  function propsChord(e: KeyboardEvent): boolean {
    const now = Date.now();
    if (now - chordAt > 800) chord = '';
    if (e.key === ' ' && !e.shiftKey) {
      chord = ' ';
      chordAt = now;
      return false;
    }
    if (chord === ' ' && e.key === 'v') {
      chord = ' v';
      chordAt = now;
      e.preventDefault();
      return true;
    }
    if (chord === ' v' && e.key === 'p') {
      chord = '';
      e.preventDefault();
      e.stopPropagation();
      issueProps.toggleShown();
      return true;
    }
    chord = '';
    return false;
  }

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
  let doc = $state<{ focus(): void; current(): _PR | null } | null>(null);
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
  const kids = $derived(store.rows.filter((r) => r.parent === p.notePath));
  const title = $derived(String(fm.title ?? p.title ?? ''));
  const html = $derived(renderMarkdown(body.replace(/^\s*#\s[^\n]*\n+/, '')));
  const stem = (x: string): string => (x.split('/').pop() ?? x).replace(/\.md$/, '');

  /** Built-in fields written through `issue.set` (SPEC-PROJECTS-V2 §3). */
  const ISSUE_SET = new Set(['type', 'status', 'priority', 'est', 'assignee', 'start', 'due', 'labels', 'cycle', 'release', 'parent', 'projects']);
  /** Built-ins `issue.set` cannot unset. */
  const KEEP = new Set(['type', 'status', 'projects']);
  /** Priority tones (SPEC-PROPRIEDADES §7). */
  const PRIO_TONE: Record<string, string> = { p0: 'danger', p1: 'warning', p2: 'info', p3: 'muted' };

  /** One property row: its type decides the editor (SPEC-PROPRIEDADES §2). */
  interface Field {
    id: string;
    label: string;
    desc: PropDesc;
    /** The raw value (built-ins: the index row's; others: the frontmatter's). */
    value: unknown;
    empty: boolean;
    builtin: boolean;
  }
  const isEmpty = (v: unknown): boolean => v == null || v === '' || (Array.isArray(v) && v.length === 0);
  const notePaths = $derived(paneNotes().map((n) => n.path));
  const labelOf = (id: string): string =>
    ({ type: t.fields.type, status: t.fields.status, projects: t.fields.projects, parent: t.fields.parent, cycle: t.fields.cycle, release: t.fields.release, priority: t.fields.priority, est: t.fields.est, assignee: t.fields.assignee, start: t.fields.start, due: t.fields.due, labels: tp21.tags.title })[id] ?? id;

  function builtinValue(id: string, r: Row): unknown {
    switch (id) {
      case 'type':
        return r.type;
      case 'status':
        return r.status;
      case 'projects':
        return r.projects;
      case 'parent': {
        const par = r.parent ? store.rows.find((x) => x.path === r.parent) : null;
        return par ? par.key || par.path : (r.parent ?? null);
      }
      case 'labels':
        return r.labels ?? [];
      default:
        return (r as unknown as Record<string, unknown>)[id] ?? null;
    }
  }

  const fields = $derived.by((): Field[] => {
    const r = row;
    if (!r || !reg) return [];
    const ctx = { issue: true, schema, notes: notePaths };
    const out: Field[] = ISSUE_FIELDS.map((id) => {
      const value = builtinValue(id, r);
      return { id, label: labelOf(id), desc: propResolve(id, value, ctx), value, empty: isEmpty(value), builtin: true };
    });
    for (const k of Object.keys(fm)) {
      if (ISSUE_FIELDS.includes(k)) continue;
      const desc = propResolve(k, fm[k], ctx);
      if (desc.type === 'hidden') continue;
      out.push({ id: k, label: k, desc, value: fm[k], empty: isEmpty(fm[k]), builtin: desc.source === 'builtin' });
    }
    return out;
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
    void propSchema(p.vaultID).then((x) => (schema = x));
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

  /** The value cell of a row (the editor's anchor). */
  function anchorOf(id: string): HTMLElement | null {
    const host = panelRoot ?? root;
    const el = host?.querySelector<HTMLElement>(`[data-prow-id="${CSS.escape(id)}"]`);
    return el?.querySelector<HTMLElement>('.pv') ?? el ?? null;
  }

  async function openEditor(e: NonNullable<typeof editing>): Promise<void> {
    if (!Editor) Editor = (await import('../props/PropEditor.svelte')).default;
    // Suggestion sources load on the first editor (SPEC-PROPRIEDADES §3).
    if (!members.length) void bookMembers(p.vaultID).then((m) => (members = m));
    void import('../../lib/suggest/source.ts').then((m) => {
      bookTags = m.indexedTags(p.vaultID).map((x) => x.name);
      bookKeys = m.indexedKeys(p.vaultID).map((x) => x.name);
    });
    editing = e;
  }

  function start(i: number, anchor?: HTMLElement | null): void {
    if (readOnly) return void toasts.push(t.issue.readOnly, 'warn');
    const f = fields[i];
    if (!f || !row) return;
    cur = i;
    if (f.desc.readonly) return void toasts.push(fmt(tpr.readOnly, { field: f.label }), 'info');
    if (f.desc.type === 'checkbox') return commitField(f, f.value !== true);
    void openEditor({ id: f.id, anchor: anchor ?? anchorOf(f.id) });
  }

  /** `a`: the add-property key box (SPEC-PROPRIEDADES §9). */
  function addProp(anchor?: HTMLElement | null): void {
    if (readOnly) return void toasts.push(t.issue.readOnly, 'warn');
    void openEditor({ id: '\u0000add', adding: true, anchor: anchor ?? anchorOf('prop-add') ?? anchorOf(fields[fields.length - 1]?.id ?? '') });
  }

  function validateKey(k: string): string | null {
    const key = k.trim();
    if (!(META_KEYS.has(key) || userPropKey(key)) || propResolve(key, null, {}).type === 'hidden') return tpr.badKey;
    if (ISSUE_FIELDS.includes(key) || Object.prototype.hasOwnProperty.call(fm, key)) return fmt(tpr.exists, { key });
    return null;
  }

  function cancelEdit(): void {
    editing = null;
    void tick().then(() => refocus());
  }

  const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

  /** A value typed into a new untyped key reads as its YAML type (§2.5). */
  function coerce(v: unknown, d: PropDesc): unknown {
    if (d.source !== 'default' || typeof v !== 'string') return v;
    if (v === 'true' || v === 'false') return v === 'true';
    if (/^-?\d+(?:[.,]\d+)?$/.test(v) && !/^0\d/.test(v)) return Number(v.replace(',', '.'));
    return v;
  }

  /** One edit = one write = one undo unit (§4): `issue.set` for the
   *  built-in issue fields, `note.meta.set` for every other key. */
  function commitField(f: Field, raw: unknown): void {
    editing = null;
    const r = row;
    if (!r) return;
    const viaIssue = f.builtin && ISSUE_SET.has(f.id);
    const v = propWriteValue(f.desc, raw, viaIssue);
    const label = fmt(t.issue.updated, { field: f.label });
    const done = (): void => {
      refocus();
      void reload(true);
    };
    if (viaIssue) {
      if (f.id === 'labels' || f.id === 'projects') {
        const next = asList(v);
        if (f.id === 'projects' && !next.length) return void toasts.push(t.picker.needOne, 'warn');
        const d = labelsDelta(asList(f.value), next);
        if (!d.add.length && !d.remove.length) return refocus();
        void store.setMany([r], f.id, d, label).then(done);
        return;
      }
      if ((v == null && KEEP.has(f.id)) || same(v, f.value)) return refocus();
      void store.setMany([r], f.id, v, label).then(done);
      return;
    }
    if (same(v, f.value) || (v == null && f.empty)) return refocus();
    void store.mutate({ calls: [{ op: 'note.meta.set', note: p.noteID, args: v == null ? { unset: [f.id] } : { set: { [f.id]: v } } }], label }).then(done);
  }

  /** `d d`: remove the property (unset); `u` / "Desfazer" undoes it. */
  function removeField(i: number): void {
    const f = fields[i];
    const r = row;
    if (!f || !r) return;
    if (readOnly) return void toasts.push(t.issue.readOnly, 'warn');
    if (f.desc.readonly) return void toasts.push(fmt(tpr.readOnly, { field: f.label }), 'info');
    if (f.builtin && KEEP.has(f.id)) return void toasts.push(fmt(tpr.cantRemove, { field: f.label }), 'warn');
    if (f.empty && f.builtin) return;
    const label = fmt(tpr.removed, { field: f.label });
    const after = (): void => void reload(true);
    if (f.builtin && ISSUE_SET.has(f.id)) void store.setMany([r], f.id, null, label).then(after);
    else void store.mutate({ calls: [{ op: 'note.meta.set', note: p.noteID, args: { unset: [f.id] } }], label }).then(after);
    toasts.push(label, 'info');
  }

  // ---- the open editor's data (SPEC-PROPRIEDADES §3) ---------------------------
  const dirOf = (path: string): string => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');
  function noteIcon(path: string): { icon: string; tone: string } {
    const n = paneNotes().find((x) => x.path === path);
    const st = kinds.noteStyle(p.vaultID, n ?? { path });
    return { icon: st.icon, tone: st.tone };
  }
  /** How a note value reads: the issue's key and title, else the note's title. */
  function noteView(v: string): { title: string; icon: string | null; tone: string | null } {
    const iss = store.rows.find((x) => x.key === v || x.path === v);
    if (iss) {
      const st = issueStyle(iss.type, reg?.types);
      return { title: `${iss.key} ${iss.title}`.trim(), icon: st.icon, tone: st.tone };
    }
    const path = noteRef(v, notePaths);
    const n = path ? paneNotes().find((x) => x.path === path) : null;
    if (!n) return { title: stem(v.replace(/^\[\[|\]\]$/g, '')), icon: null, tone: null };
    const st = kinds.noteStyle(p.vaultID, n);
    return { title: n.title || stem(n.path), icon: st.icon, tone: st.tone };
  }
  function tagItems(cur: readonly string[]): PropSuggestion[] {
    const seen = new Set<string>();
    const out: PropSuggestion[] = [];
    for (const l of [...knownLabels(reg, store.rows), ...bookTags, ...cur]) {
      const k = l.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ id: l, label: labelName(reg, l), color: toneColor(reg?.label(l)?.color) ?? null });
    }
    return out;
  }
  function personItems(cur: readonly string[]): PropSuggestion[] {
    const out: PropSuggestion[] = members.map((m) => ({ id: m.username, label: m.username, hint: m.name !== m.username ? m.name : undefined }));
    for (const c of cur) if (!out.some((x) => x.id === c)) out.push({ id: c, label: c });
    return out;
  }
  function noteItems(): PropSuggestion[] {
    return paneNotes()
      .filter((n) => /\.md$/i.test(n.path))
      .map((n) => {
        const st = kinds.noteStyle(p.vaultID, n);
        return { id: n.path, label: n.title || stem(n.path), hint: dirOf(n.path), icon: st.icon, tone: st.tone };
      });
  }

  const edField = $derived.by((): Field | null => {
    const e = editing;
    if (!e || e.adding) return null;
    const f = fields.find((x) => x.id === e.id);
    if (f) return f;
    return e.fresh ? { id: e.id, label: e.id, desc: propResolve(e.id, undefined, { issue: true, schema, notes: notePaths }), value: null, empty: true, builtin: false } : null;
  });
  const FALLBACK_DESC: PropDesc = { type: 'text', source: 'default' };
  const edDesc = $derived<PropDesc | null>(editing?.adding ? { type: 'select', source: 'default' } : (edField?.desc ?? null));
  /** The editor's value: persons without `@`, notes as paths (a wikilink read as its path). */
  const edValue = $derived.by((): unknown => {
    const f = edField;
    if (!f) return null;
    if (f.desc.type === 'person') {
      const l = asList(f.value).map((x) => x.replace(/^@/, ''));
      return f.desc.multi ? l : (l[0] ?? null);
    }
    if (f.desc.type === 'note' && f.id !== 'parent') {
      const l = asList(f.value).map((x) => noteRef(x, notePaths) ?? x);
      return f.desc.multi ? l : (l[0] ?? null);
    }
    return f.value;
  });
  const edItems = $derived.by((): PropSuggestion[] => {
    const e = editing;
    const r = row;
    if (!e || !reg || !r) return [];
    if (e.adding) {
      const keys = new Set<string>();
      for (const k of [...Object.keys(schema), ...bookKeys]) if (!validateKey(k)) keys.add(k);
      return [...keys].map((k) => {
        const d = propResolve(k, undefined, { issue: true, schema });
        return { id: k, label: k, hint: tpr.types[d.type] };
      });
    }
    const f = edField;
    if (!f) return [];
    const cur = asList(edValue);
    if (f.builtin)
      switch (f.id) {
        case 'status':
          return reg.statuses.map((x) => ({ id: x.id, label: x.name, color: stageColor(x) }));
        case 'type':
          return [...reg.types].sort((a, b) => a.level - b.level).map((x) => {
            const st = issueStyle(x.id, reg.types);
            return { id: x.id, label: x.name, hint: 'L' + x.level, icon: st.icon, tone: st.tone };
          });
        case 'priority':
          return [{ id: '', label: tpr.none }, ...['p0', 'p1', 'p2', 'p3'].map((x) => ({ id: x, label: x, tone: PRIO_TONE[x] }))];
        case 'projects':
          return store.projectChoices().map((x) => ({ id: x.path, label: x.title, hint: dirOf(x.path), ...noteIcon(x.path) }));
        case 'parent': {
          const lvl = reg.level(r.type).level;
          return [{ id: '', label: tpr.none }, ...store.rows.filter((x) => x.path !== r.path && reg.level(x.type).level < lvl).map((x) => {
            const st = issueStyle(x.type, reg.types);
            return { id: x.key || x.path, label: `${x.key} ${x.title}`.trim(), icon: st.icon, tone: st.tone };
          })];
        }
        case 'cycle':
          return [{ id: '', label: t.picker.noCycle }, ...store.cycleChoices().map((c) => ({ id: c.path, label: c.title, ...noteIcon(c.path) }))];
        case 'release':
          return [{ id: '', label: t.picker.noRelease }, ...store.releaseChoices().map((c) => ({ id: c.path, label: c.title, ...noteIcon(c.path) }))];
      }
    switch (f.desc.type) {
      case 'tags':
        return tagItems(cur);
      case 'person':
        return personItems(cur);
      case 'note':
        return noteItems();
      case 'select':
      case 'multiselect':
      case 'list': {
        const opts = (f.desc.options ?? []).filter((o) => !o.startsWith('registry:'));
        return [...new Set([...opts, ...cur])].map((o) => ({ id: o, label: o }));
      }
    }
    return [];
  });
  /** Free values: lists, tags, persons and selects without a fixed set. */
  const edAllowNew = $derived.by((): boolean => {
    if (editing?.adding) return true;
    const f = edField;
    if (!f) return false;
    if (f.builtin && ['status', 'type', 'priority', 'projects', 'parent', 'cycle', 'release'].includes(f.id)) return false;
    const d = f.desc;
    if (d.type === 'note') return false;
    if ((d.type === 'select' || d.type === 'multiselect') && d.options?.length) return false;
    return true;
  });

  function onEditorCommit(v: unknown): void {
    const e = editing;
    if (!e) return;
    if (e.adding) {
      const k = String(v ?? '').trim();
      if (!k) return cancelEdit();
      editing = { id: k, anchor: e.anchor, fresh: true };
      return;
    }
    const f = edField;
    if (!f) return cancelEdit();
    commitField(f, e.fresh ? coerce(v, f.desc) : v);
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
          if (i >= 0) return start(i, r.el.querySelector<HTMLElement>('.pv') ?? r.el), true;
          if (r.id === 'prop-add') return addProp(r.el), true;
          return false;
        }
        if (kind === 'task' || kind === 'flow' || !r) return p.onsource?.(), true;
        return false;
      }
    }
    return false;
  }

  /** `a` adds a property, `d d` removes the one under the cursor
   *  (SPEC-PROPRIEDADES §9); the panel's own keys run first. */
  let dAt = 0;
  function propKeys(e: KeyboardEvent, i: number): boolean {
    if (e.ctrlKey || e.metaKey || e.altKey || composing) return false;
    if (e.key === 'a') {
      e.preventDefault();
      e.stopPropagation();
      addProp();
      return true;
    }
    if (e.key === 'd' && i >= 0) {
      e.preventDefault();
      e.stopPropagation();
      if (Date.now() - dAt < 800) {
        dAt = 0;
        removeField(i);
      } else dAt = Date.now();
      return true;
    }
    dAt = 0;
    return false;
  }

  function panelUnhandled(e: KeyboardEvent): void {
    const pr = doc?.current();
    if (propKeys(e, pr?.kind === 'field' ? fields.findIndex((f) => f.id === pr.id) : -1)) return;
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
      : [{ keys: 'e', label: k.edit }, { keys: 'a', label: tpr.legendAdd }, { keys: 'dd', label: tpr.legendRemove }, { keys: 'x', label: k.done }];
    return { mode: k.panelMode, items: [{ keys: 'j k', label: k.row }, ...rowKeys, { keys: 'i', label: k.text }, { keys: kind === 'field' ? 'C' : 'c', label: k.comment }, { keys: 'J K', label: k.jump }, { keys: 'u', label: k.undo }, { keys: 'Tab', label: k.panel }, { keys: 'Esc', label: k.close }] };
  }

  let gPending = false;
  function onkey(e: KeyboardEvent): void {
    if (e.defaultPrevented || editing) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if ((e.target as HTMLElement).closest('input, select, textarea, a[href], .ip-body')) return;
    if (propsChord(e)) return;
    if (propKeys(e, cur)) return;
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

  const legend = { mode: t.issue.legendMode, items: [{ keys: 'j k', label: t.issue.fieldsKey }, { keys: 'e ⏎', label: t.issue.edit }, { keys: 'a', label: tpr.legendAdd }, { keys: 'dd', label: tpr.legendRemove }, { keys: 'gp', label: t.issue.openProject }, { keys: 'i', label: t.issue.markdown }] };
  /** Always shown; the other properties show when set and fold behind
   *  `+N` when empty (SPEC-QUADRO-VIVO §11). */
  const MAIN = ['status', 'type', 'priority', 'assignee', 'projects'];
  const folded = $derived(fields.filter((f) => !MAIN.includes(f.id) && f.empty).length);
  const closed = $derived(!!row && categoryClosed(row.category));
  /** A flow target's row (`x` / `Enter`): one status write, checked against the policy. */
  function moveTo(to: string): void {
    if (readOnly) return void toasts.push(t.issue.readOnly, 'warn');
    if (!row || row.status === to) return;
    void store.setMany([row], 'status', to, fmt(t.issue.updated, { field: t.fields.status })).then(() => reload(true));
  }
</script>

{#snippet valueView(f: Field)}
  {@const d = f.desc}
  {#if f.empty && d.type !== 'checkbox'}<span class="none">{f.id === 'labels' ? tp21.tags.none : t.issue.none}</span>
  {:else if d.type === 'status'}
    {@const st = reg?.status(String(f.value)) ?? null}
    <span class="pv-pill" style="--tone: {stageColor(st)}" data-testid="issue-prop-status"><StageIcon icon={stageIcon(st)} size={10} />{st?.name ?? String(f.value)}</span>
  {:else if f.builtin && f.id === 'type'}
    {@const ts = issueStyle(String(f.value), reg?.types)}
    <span class="pv-ic"><NoteIcon kind={ts.icon} size={13} tone={ts.tone} dash={!!ts.unregistered} /></span>{reg?.type(String(f.value))?.name ?? String(f.value)}
  {:else if f.builtin && f.id === 'priority'}
    <span class="pv-dot" style="--tone: {toneVar(PRIO_TONE[String(f.value)] ?? 'muted')}" aria-hidden="true"></span>{String(f.value)}
  {:else if d.type === 'person'}
    {#each asList(f.value) as u, k (u)}{#if k}<span class="pv-sep">,</span>{/if}<span class="pv-person">@{u.replace(/^@/, '')}</span>{/each}
  {:else if d.type === 'note'}
    {#each asList(f.value) as v (v)}
      {@const n = noteView(v)}
      <span class="pv-note">{#if n.icon}<NoteIcon kind={n.icon} size={12} tone={n.tone} />{/if}<span>{n.title}</span></span>
    {/each}
  {:else if d.type === 'tags'}
    {#each asList(f.value) as l (l)}<span class="pv-tag" style={labelStyle(reg, l)} data-testid="issue-tag">#{labelName(reg, l)}</span>{/each}
  {:else if d.type === 'list' || d.type === 'multiselect'}
    {#each asList(f.value) as l (l)}<span class="pv-chip">{l}</span>{/each}
  {:else if d.type === 'date' || d.type === 'datetime'}
    {@const dt = isoDateTime(String(f.value).trim())}
    {#if dt[0]}<span class="pv-date" class:late={f.id === 'due' && dt[0] < hdrToday && !closed} title={String(f.value)}>{shortDayLabel(dt[0], hdrToday)}{dt[1] ? ` ${dt[1]}` : ''}</span>{:else}{String(f.value)}{/if}
  {:else if d.type === 'checkbox'}
    <span class="pv-check" class:on={f.value === true} role="img" aria-label={f.value === true ? tpr.yes : tpr.no}>{#if f.value === true}<svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M2.5 6.2l2.3 2.3 4.7-5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" /></svg>{/if}</span>
  {:else if d.type === 'raw'}
    <span class="pv-raw">{JSON.stringify(f.value)}</span>
  {:else}{String(f.value)}{/if}
{/snippet}

{#snippet propRow(f: Field, i: number, cursor: boolean)}
  <div class="pr" class:empty={f.empty} class:cur={cursor} class:ro={f.desc.readonly || readOnly} data-prow="field" data-prow-id={f.id} data-type={f.desc.type} data-testid="issue-prop">
    <span class="pl" title={f.builtin ? undefined : `${f.label} · ${tpr.types[f.desc.type]}`}>{f.label}</span>
    <button type="button" class="pv" tabindex="-1" onclick={(e) => start(i, e.currentTarget)} title={f.desc.type === 'date' || f.desc.type === 'datetime' ? String(f.value ?? '') : f.label}>{@render valueView(f)}</button>
  </div>
{/snippet}

{#snippet addRow()}
  {#if row && !readOnly}<button type="button" class="pr-add" data-prow="action" data-prow-id="prop-add" onclick={(e) => addProp(e.currentTarget)} data-testid="prop-add">+ {tpr.add}</button>{/if}
{/snippet}

{#snippet fieldGrid()}
  <div class="ip-props" aria-label={t.issue.fieldsKey}>
    {#each fields as f, i (f.id)}{@render propRow(f, i, i === cur)}{/each}
    {@render addRow()}
  </div>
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
      hidden={folded}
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
        {#each fields as f, i (f.id)}
          {#if all || MAIN.includes(f.id) || !f.empty}{@render propRow(f, i, false)}{/if}
        {/each}
        {@render addRow()}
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
  </div>
{:else}
<!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_no_noninteractive_tabindex -->
<section class="ip" data-space-leader bind:this={root} bind:clientWidth={paneWidth} tabindex="0" onkeydown={onkey} use:legendWhileFocused={legend} aria-label={`${fmt(t.issue.aria, { key: row?.key ?? '' })} ${title}`} data-testid="issue2-view">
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
    {#if paneLayout === 'hidden'}<button type="button" class="ui-btn ghost sm icon" onclick={() => issueProps.setShown(true)} title={tq.panel.railShow} aria-label={tq.panel.railShow} data-testid="issue-props-show">⇤</button>{/if}
    {#if p.paneControls}{@render p.paneControls()}{/if}
  </header>
  <div class="ip-cols">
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
        {#if paneLayout === 'top'}{@render fieldGrid()}{/if}
      {:else if store.loading}
        <p class="ip-load" aria-busy="true">{t.issue.loading}</p>
      {/if}
      {@render kidsList(false)}
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
      <div class="ip-body rendered lumi-prose" onclick={bodyClick}>{@html html}</div>
    </article>
  </div>
  {#if paneLayout === 'rail' && fields.length}
    <aside class="ip-rail" aria-label={tq.panel.props} data-testid="issue-props-rail">
      <div class="ip-rail-head">
        <span>{tq.panel.props}</span>
        <button type="button" class="ui-btn ghost sm icon" onclick={() => issueProps.setPlace('top')} title={tq.panel.railTop} aria-label={tq.panel.railTop} data-testid="issue-props-top">⤒</button>
        <button type="button" class="ui-btn ghost sm icon" onclick={() => issueProps.setShown(false)} title={tq.panel.railHide} aria-label={tq.panel.railHide} data-testid="issue-props-hide">⇥</button>
      </div>
      {@render fieldGrid()}
    </aside>
  {/if}
  </div>
</section>
{/if}

{#if editing && Editor && edDesc}
  {#key editing?.id}
    <Editor desc={edDesc ?? FALLBACK_DESC} label={editing?.adding ? tpr.addKey : (edField?.label ?? editing?.id ?? '')} value={editing?.adding ? null : edValue} today={hdrToday} anchor={editing?.anchor ?? null} items={edItems} allowNew={edAllowNew} validate={editing?.adding ? validateKey : undefined} placeholder={editing?.adding ? tpr.addHint : undefined} oncommit={onEditorCommit} oncancel={cancelEdit} />
  {/key}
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
  .ip-cols { flex: 1; min-height: 0; display: flex; }
  .ip-rail { flex: 0 0 280px; min-height: 0; overflow: auto; padding: var(--sp-4) var(--sp-3); box-sizing: border-box; border-left: 1px solid var(--hairline); }
  .ip-rail-head { display: flex; align-items: center; gap: 2px; margin: 0 0 var(--sp-2); padding: 0 6px; font-size: 12px; color: var(--ink-3); }
  .ip-rail-head span { flex: 1; }
  .ip-scroll { flex: 1; min-width: 0; min-height: 0; overflow: auto; padding: var(--sp-5) clamp(var(--sp-4), 3vw, var(--sp-6)) var(--sp-7); }
  .ip-page { max-width: calc(var(--md-measure) + 2px); margin: 0 auto; }
  .ip-progress { display: flex; flex-direction: column; gap: 4px; max-width: 420px; margin: 0 0 var(--sp-3); }
  .ip-late { font: 11px var(--font-mono); color: var(--color-warning); }
  .ip-panel { position: relative; height: 100%; min-height: 0; background: var(--surface-1, var(--surface-0)); }
  .ip-stage { display: inline-flex; gap: 5px; align-items: center; color: var(--tone); padding: 1px 8px 1px 6px; border-radius: 999px; background: color-mix(in oklch, var(--tone) 12%, transparent); font-size: 11.5px; white-space: nowrap; }
  /* Typed properties (SPEC-PROPRIEDADES §7): a calm label / value grid.
     Top line: compact `label value` chips; rail and page: two aligned
     columns. Hover shows the affordance only; the cursor is the panel's. */
  .pr { display: inline-flex; align-items: baseline; gap: 6px; max-width: 100%; min-height: 24px; padding: 1px 6px; border-radius: 6px; font-size: 13px; color: var(--ink-1, var(--color-text)); }
  .pr .pl { color: var(--ink-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pv { all: unset; cursor: pointer; display: inline-flex; flex-wrap: wrap; align-items: center; gap: 3px 5px; min-width: 0; max-width: 100%; border-radius: 5px; padding: 0 3px; margin: 0 -3px; transition: background-color 120ms var(--ease, ease-out); }
  .pr:not(.ro) .pv:hover { background: var(--surface-2); }
  .pr.ro .pv { cursor: default; }
  .pv:focus-visible { box-shadow: var(--focus-ring); }
  :global(.pd-rail) .pr, .ip-props .pr { display: grid; grid-template-columns: 9ch minmax(0, 1fr); align-items: baseline; gap: 8px; min-height: 28px; padding: 3px 6px; box-sizing: border-box; width: 100%; }
  :global(.pd-rail) .pr .pl, .ip-props .pr .pl { font-size: 12px; }
  :global(.pd-rail) .pv, .ip-props .pv { justify-self: start; line-height: 1.45; }
  .ip-props { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 0 var(--sp-4); margin: 0 0 var(--sp-4); padding-bottom: var(--sp-3); border-bottom: 1px solid var(--hairline); }
  .pr.cur { background: var(--accent-wash); box-shadow: inset 2px 0 0 var(--accent); }
  .none { color: var(--ink-3); }
  .pv-pill { --tone: var(--ink-3); display: inline-flex; gap: 5px; align-items: center; color: var(--tone); padding: 0 8px 0 6px; border-radius: 999px; background: color-mix(in oklch, var(--tone) 12%, transparent); font-size: 12px; line-height: 20px; white-space: nowrap; }
  .pv-ic { display: inline-flex; align-self: center; }
  .pv-dot { --tone: var(--ink-3); width: 7px; height: 7px; border-radius: 50%; background: var(--tone); align-self: center; }
  .pv-sep { color: var(--ink-3); margin-left: -4px; }
  .pv-person { color: var(--ink-1, var(--color-text)); }
  .pv-note { display: inline-flex; align-items: center; gap: 4px; min-width: 0; max-width: 100%; }
  .pv-note > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .pv-tag { color: var(--tag, var(--ink-2)); font-size: 12.5px; }
  .pv-chip { font-size: 12px; padding: 0 7px; border-radius: 999px; background: var(--surface-2); color: var(--ink-2, var(--ink-1)); line-height: 20px; }
  .pv-date { font-variant-numeric: tabular-nums; }
  .pv-date.late { color: var(--color-warning); }
  .pv-check { width: 14px; height: 14px; border-radius: 4px; border: 1px solid var(--hairline-strong, var(--ink-3)); display: inline-grid; place-items: center; align-self: center; box-sizing: border-box; }
  .pv-check.on { background: var(--accent); border-color: var(--accent); color: var(--color-background); }
  .pv-raw { font-family: var(--font-mono); font-size: 11.5px; color: var(--ink-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
  .pr-add { all: unset; cursor: pointer; display: inline-block; padding: 2px 6px; border-radius: 6px; font-size: 12px; color: var(--ink-3); }
  .pr-add:hover { color: var(--accent-ink, var(--accent)); }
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
  .none { color: var(--ink-3); }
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
