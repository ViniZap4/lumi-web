<script lang="ts">
  // The issue note view of model 2 (SPEC-PROJECTS-V2 §6.1): the note IS the
  // issue. The quiet note (SPEC-QUADRO-VIVO §10.5, §11.1): one properties
  // line under the title opens the typed grid (set rows only, `Caminho`,
  // `Sub-issues`, `+ propriedade`); the conversation line sits at the
  // bottom. Every property edit is ONE `issue.set` / `note.meta.set`.
  // Keys: Space v p grid · j/k field · e / ⏎ edit · a add · dd remove ·
  // Space v c / C conversations · i markdown (Nota) · gp the project.
  import { onMount, tick, untrack } from 'svelte';
  import type { NoteViewProps } from '../../lib/note-views.ts';
  import { usePaneNotes } from '../../lib/pane-notes.ts';
  import { books } from '../../lib/books.svelte.ts';
  import { toasts } from '../../lib/toasts.svelte.ts';
  import { renderMarkdown } from '../../lib/markdown.ts';
  import { loadNote } from '../../lib/note-content.ts';
  import { legendWhileFocused } from '../../lib/view-legend.svelte.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';
  import t from '../../lib/i18n/catalog/projects2.ts';
  import { ProjectsStore2 } from '../../lib/projects2/store.svelte.ts';
  import type { Row } from '../../lib/projects2/types.ts';
  import { adoptHost } from '../../lib/projects2/adopt-host.svelte.ts';
  import { knownLabels, labelName, labelStyle, toneColor } from '../../lib/projects2/labels.ts';
  import tp21 from '../../lib/i18n/catalog/p21.ts';
  import NoteIcon from '../NoteIcon.svelte';
  import { issueStyle } from '../../lib/kindstyle.ts';
  import { isStrongTone, toneInk, toneVar } from '../../lib/tones.ts';
  import { editorSettings } from '../../lib/editor-settings.svelte.ts';
  import StageIcon from './StageIcon.svelte';
  import { statsOf, stageColor, stageIcon, stageInk } from '../../lib/projects2/quadro.svelte.ts';
  import { validateIssueFlow } from '../../lib/ops/flow.ts';
  import { categoryClosed } from '../../lib/ops/projects2-parse.ts';
  import { panel } from '../../lib/panel.svelte.ts';
  import { renderBlocks, createDocRenderCache, taskAtPlace, type TaskPlace } from '../../lib/markdown.ts';
  import { taskStatuses } from '../../lib/task-statuses.svelte.ts';
  import { applyChanges, statusArgs, statusToast, taskStatusChanges, type StatusChange } from '../../lib/task-status-edit.ts';
  import { panelBodySource } from '../../lib/panel-body.ts';
  import MarkdownView from '../MarkdownView.svelte';
  import PanelDoc, { type PanelRow, type PanelRowKind } from '../panel/PanelDoc.svelte';
  import PanelHead from '../panel/PanelHead.svelte';
  import PanelFlow from '../panel/PanelFlow.svelte';
  import PropLine, { gridIn } from '../note/PropLine.svelte';
  import ConversationLine from '../note/ConversationLine.svelte';
  import { compose } from '../../lib/notaline.ts';
  import { hideCommentSection } from '../../lib/comment-section.ts';
  import { trailDisplay } from '../../lib/ops/trail.ts';
  import tn from '../../lib/i18n/catalog/quiet.ts';
  import * as api from '../../lib/api.ts';
  import tq from '../../lib/i18n/catalog/quadro.ts';
  import te from '../../lib/i18n/catalog/editorShell.ts';
  import tpr from '../../lib/i18n/catalog/props.ts';
  import { ISSUE_FIELDS, asList, isoDateTime, noteRef, propResolve, type PropDesc } from '../../lib/props/types.ts';
  import { planPropRemove, planPropWrite, type PropWrite } from '../../lib/props/write.ts';
  import { META_KEYS, userPropKey } from '../../lib/ops/meta.ts';
  import { bookMembers, propSchema } from '../../lib/props/sources.ts';
  import { noteProps, railed } from '../../lib/props/placement.svelte.ts';
  import { shortDayLabel } from '../../lib/date-chips.ts';
  import tcy from '../../lib/i18n/catalog/cycles.ts';
  import { kinds } from '../../lib/kind-index.svelte.ts';
  import type { PanelRow as _PR } from '../panel/PanelDoc.svelte';
  import type { PropSuggestion } from '../props/PropEditor.svelte';
  import { pickId } from '../../lib/pick-current.ts';
  import { heldOnce } from '../../lib/held-key.ts';
  import IssueLinks, { type LinkBox } from './IssueLinks.svelte';
  import { IssueLinksMax, canonicalLinkURL, issueLinkRows, linkItemURL, linkTitleReason } from '../../lib/ops/issue-links.ts';

  const paneNotes = usePaneNotes();
  const p: NoteViewProps = $props();
  const readOnly = $derived(books.isReadOnly(p.vaultID));

  const me = untrack(() => books.usernameFor(p.vaultID));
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

  // A whole note: the grid opens in place of the line, or in a right rail
  // with the device's `Lateral` preference from 1100 px (§11.1).
  let paneWidth = $state(0);
  const gridOpen = $derived(noteProps.isOpen('note'));
  const rail = $derived(gridOpen && railed(noteProps.place, { panel: false, width: paneWidth }));
  let convLine = $state<{ open(c?: boolean): void; toggle(): void } | null>(null);
  let scrollEl = $state<HTMLElement | null>(null);
  let kidsOpen = $state(false);
  function toggleGrid(): void {
    noteProps.toggle('note');
    cur = Math.max(0, visible[0] ?? 0);
    refocus();
  }
  /** The line's click (`key`: the item's property, its editor opens). */
  function openGrid(key: string | null): void {
    noteProps.setOpen(inPanel ? 'panel' : 'note', true);
    // The clicked line leaves the DOM: the keyboard stays on the note.
    if (inPanel) doc?.focus();
    else refocus();
    if (!key) return;
    void tick().then(() => {
      const i = fields.findIndex((f) => f.id === key);
      if (i >= 0) start(i, anchorOf(key));
    });
  }
  let chord = '';
  let chordAt = 0;
  /** `Space v p` / `Space v c` in the pane (the shell still sees Space as its leader). */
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
    if (chord === ' v' && (e.key === 'p' || e.key === 'c')) {
      chord = '';
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'c') convLine?.toggle();
      else toggleGrid();
      return true;
    }
    chord = '';
    return false;
  }

  const meta = $derived(paneNotes().find((n) => n.id === p.noteID) ?? null);
  // In the floating panel (SPEC-QUADRO-VIVO §11, LUMI-271) the panel IS the
  // note: compact header, the properties line, the flow line, the body
  // rendered and interactive, the conversation line (PanelDoc: one j/k list).
  const inPanel = $derived(!!p.bodyEditor);
  // The header shows the body's task progress and overdue (§6.2, §7).
  const hdrToday = (() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  })();
  const hdrStats = $derived(body ? statsOf(body, fm.trail, p.vaultID, hdrToday) : null);
  let doc = $state<{ focus(): void; focusBody(): void; current(): _PR | null } | null>(null);
  let panelRoot = $state<HTMLElement | null>(null);
  const docCache = createDocRenderCache();
  // The rendered body: no title line, no comments section (the conversation line).
  const title = $derived(String(fm.title ?? p.title ?? ''));
  const shownSrc = $derived(inPanel ? panelBodySource(body, taskStatuses.heading(p.vaultID), title) : '');
  const blocks = $derived(inPanel && taskStatuses.rev >= 0 ? renderBlocks(shownSrc, { cache: docCache, taskStatuses: taskStatuses.list(p.vaultID) }) : []);
  const flowList = $derived.by(() => {
    const l = store.model?.reg.statuses ?? [];
    return validateIssueFlow(l) ? l.map(({ step: _s, to: _t, ...x }) => x) : l;
  });
  const row = $derived<Row | null>(store.rows.find((r) => r.path === p.notePath) ?? null);
  const reg = $derived(store.model?.reg ?? null);
  const kids = $derived(store.rows.filter((r) => r.parent === p.notePath));
  const html = $derived(renderMarkdown(hideCommentSection(body.replace(/^\s*#\s[^\n]*\n+/, ''), taskStatuses.heading(p.vaultID))));
  const stem = (x: string): string => (x.split('/').pop() ?? x).replace(/\.md$/, '');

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

  // ---- external links (SPEC-PROJECTS §3.4): one `links` row, chips, the paste box ----
  const linkRows = $derived(issueLinkRows(fm.links));
  let linkBox = $state<LinkBox | null>(null);
  /** The chip under the keyboard cursor on the `links` row (-1: the row itself). */
  let linkCur = $state(-1);

  const fields = $derived.by((): Field[] => {
    const r = row;
    if (!r || !reg) return [];
    const ctx = { issue: true, schema, notes: notePaths };
    const out: Field[] = ISSUE_FIELDS.map((id) => {
      const value = builtinValue(id, r);
      return { id, label: labelOf(id), desc: propResolve(id, value, ctx), value, empty: isEmpty(value), builtin: true };
    });
    // `links` is written only by issue.link.add / issue.link.remove (never note.meta.set on an issue).
    out.push({ id: 'links', label: t.links.title, desc: { type: 'links', source: 'builtin' }, value: fm.links ?? null, empty: linkRows.length === 0, builtin: true });
    for (const k of Object.keys(fm)) {
      if (ISSUE_FIELDS.includes(k) || k === 'links') continue;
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
    if (f.desc.type === 'links') return openLinkBox({ mode: 'add' });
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
    // An empty built-in is offered first (the grid only shows set rows).
    if (fields.some((f) => f.id === key && f.builtin && f.empty)) return null;
    if (!(META_KEYS.has(key) || userPropKey(key)) || propResolve(key, null, {}).type === 'hidden') return tpr.badKey;
    if (ISSUE_FIELDS.includes(key) || Object.prototype.hasOwnProperty.call(fm, key)) return fmt(tpr.exists, { key });
    return null;
  }

  function cancelEdit(): void {
    editing = null;
    void tick().then(() => refocus());
  }

  /** Runs one property write (§4): one op, one changeset, one undo unit. */
  function runWrite(w: PropWrite, label: string, after: () => void): boolean {
    const r = row;
    if (!r) return false;
    if (w.kind === 'issue.set') void store.setMany([r], w.field, w.value, label).then(after);
    else if (w.kind === 'note.meta.set') void store.mutate({ calls: [{ op: 'note.meta.set', note: p.noteID, args: w.args }], label }).then(after);
    else return false;
    return true;
  }

  /** One edit = one write = one undo unit (§4; the route and the value
   *  shape come from lib/props/write.ts). */
  function commitField(f: Field, raw: unknown): void {
    editing = null;
    if (!row) return;
    const w = planPropWrite(f, raw);
    if (w.kind === 'need-one') return void toasts.push(t.picker.needOne, 'warn');
    const done = (): void => {
      refocus();
      void reload(true);
    };
    if (!runWrite(w, fmt(t.issue.updated, { field: f.label }), done)) refocus();
  }

  /** `d d`: remove the property (unset); `u` / "Desfazer" undoes it. */
  function removeField(i: number): void {
    const f = fields[i];
    if (!f || !row) return;
    if (readOnly) return void toasts.push(t.issue.readOnly, 'warn');
    if (f.desc.type === 'links') return void toasts.push(t.links.removeKey, 'info');
    const w = planPropRemove(f);
    if (w.kind === 'read-only') return void toasts.push(fmt(tpr.readOnly, { field: f.label }), 'info');
    if (w.kind === 'keep') return void toasts.push(fmt(tpr.cantRemove, { field: f.label }), 'warn');
    const label = fmt(tpr.removed, { field: f.label });
    if (runWrite(w, label, () => void reload(true))) toasts.push(label, 'info');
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
    // Status and type as the list has them (an alias reads as its entry).
    if (f.builtin && row && reg && (f.id === 'status' || f.id === 'type')) return pickId(row, f.id, reg, store.rows) || f.value;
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
      const empty = fields.filter((f) => f.builtin && f.empty).map((f) => ({ id: f.id, label: f.label, hint: tpr.types[f.desc.type] }));
      const keys = new Set<string>();
      for (const k of [...Object.keys(schema), ...bookKeys]) if (!validateKey(k) && !empty.some((x) => x.id === k)) keys.add(k);
      return [
        ...empty,
        ...[...keys].map((k) => {
          const d = propResolve(k, undefined, { issue: true, schema });
          return { id: k, label: k, hint: tpr.types[d.type] };
        }),
      ];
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
      if (k === 'links') {
        editing = null;
        return openLinkBox({ mode: 'add' });
      }
      editing = { id: k, anchor: e.anchor, fresh: !fields.some((f) => f.id === k) };
      return;
    }
    const f = edField;
    if (!f) return cancelEdit();
    commitField(f, v);
  }

  function openLinkBox(b: LinkBox): void {
    if (readOnly) return void toasts.push(t.issue.readOnly, 'warn');
    if (!row) return;
    if (!(inPanel ? noteProps.isOpen('panel') : gridOpen)) openGrid(null);
    if (!inPanel) cur = fields.findIndex((f) => f.id === 'links');
    linkBox = b;
  }
  function closeLinkBox(): void {
    linkBox = null;
    void tick().then(() => (inPanel ? doc?.focus() : refocus()));
  }

  /** `Enter` in the paste box: checked with the planners' rules first, then ONE `issue.link.add` (one undo unit). */
  async function submitLink(rawURL: string, title: string | undefined): Promise<string | null> {
    if (!row || readOnly) return t.issue.readOnly;
    const c = canonicalLinkURL(rawURL);
    if (c.reason !== '') return t.links.errors[c.reason as keyof typeof t.links.errors] ?? t.links.errors.url_malformed;
    if (title && linkTitleReason(title) !== '') return t.links.errors.title_invalid;
    const there = linkRows.find((r) => r.link?.url === c.url)?.link ?? null;
    if (!there && linkRows.length >= IssueLinksMax) return t.links.errors.too_many;
    if (there && (title === undefined || title === (there.title ?? ''))) {
      toasts.push(t.links.unchanged, 'info');
      closeLinkBox();
      return null;
    }
    const args: Record<string, unknown> = title === undefined ? { url: c.url } : { url: c.url, title };
    const ok = await store.mutate({ calls: [{ op: 'issue.link.add', note: p.noteID, args }], label: there ? t.links.retitled : t.links.added });
    if (!ok) return '';
    closeLinkBox();
    void reload(true);
    return null;
  }

  /** `d d` on a chip: ONE `issue.link.remove` (one changeset, "Desfazer" restores it). An item that breaks the rules goes by its exact URL. */
  function removeLink(i: number): void {
    const r = linkRows[i];
    if (!r || !row) return;
    if (readOnly) return void toasts.push(t.issue.readOnly, 'warn');
    const url = r.link?.url ?? linkItemURL(r.item);
    linkCur = Math.min(linkCur, linkRows.length - 2);
    void store.mutate({ calls: [{ op: 'issue.link.remove', note: p.noteID, args: { url } }], label: t.links.removed }).then(() => reload(true));
  }

  function copyLink(i: number): void {
    const l = linkRows[i]?.link;
    if (!l) return;
    void navigator.clipboard?.writeText(l.url).then(
      () => toasts.push(t.links.copied, 'info'),
      () => toasts.push(t.links.copyFailed, 'warn'),
    );
  }

  function chipEl(i: number): HTMLElement | null {
    return (panelRoot ?? root)?.querySelectorAll<HTMLElement>('[data-testid="issue-links"] > li > .lk')[i] ?? null;
  }

  /** The `links` row's keys (§3.4): `a` the paste box; on a chip `Enter` opens, `y` copies, `e` edits the title, `d d` removes. */
  let ldAt = 0;
  function linkKeys(e: KeyboardEvent, i: number): boolean {
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    const stop = (): true => {
      e.preventDefault();
      e.stopPropagation();
      return true;
    };
    if (e.key === 'a') {
      openLinkBox({ mode: 'add' });
      return stop();
    }
    if (i < 0) return false;
    const r = linkRows[i];
    if (!r) return false;
    if (e.key === 'd') {
      if (Date.now() - ldAt < 800) {
        ldAt = 0;
        removeLink(i);
      } else ldAt = Date.now();
      return stop();
    }
    ldAt = 0;
    if (e.key === 'y') {
      copyLink(i);
      return stop();
    }
    if (e.key === 'e' && r.link) {
      openLinkBox({ mode: 'title', url: r.link.url, title: r.link.title ?? '' });
      return stop();
    }
    if (e.key === 'Enter' && !inPanel) {
      chipEl(i)?.click();
      return stop();
    }
    return false;
  }
  const linkIndex = (r: PanelRow | null): number => (r?.kind === 'link' && r.id.startsWith('link:') ? Number(r.id.slice(5)) : -1);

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
  async function toggleBodyTask(at: TaskPlace, change: StatusChange = { cycle: true }): Promise<void> {
    if (readOnly) return void toasts.push(t.issue.readOnly, 'warn');
    const full = body;
    const set = taskStatuses.set(p.vaultID);
    const local = taskStatusChanges(full, at, change, set);
    if (!local) return void toasts.push(te.headless.taskGone, 'warn');
    if (!local.changes.length) return;
    body = applyChanges(full, local.changes);
    const { taskStatusCallAt } = await import('../../lib/ops/tasks.ts');
    // A click goes out as the explicit next symbol (a retry stays idempotent).
    const call = taskStatusCallAt(full, local.marker.box, change.cycle ? { symbol: set.of(local.marker.symbol).next } : statusArgs(change));
    if (!call) {
      body = full;
      return void toasts.push(tq.tasks.failed, 'warn');
    }
    await taskWrite(call.args as unknown as Record<string, unknown>, statusToast(body[local.marker.box] ?? '', set));
  }

  /** `X`: cancel the task, or reopen a cancelled one (§9.2). */
  function cancelBodyTask(at: TaskPlace): void {
    const set = taskStatuses.set(p.vaultID);
    const list = taskStatuses.list(p.vaultID);
    const symbol = set.of(at.symbol).type === 'CANCELLED' ? (list.find((x) => x.type === 'TODO')?.symbol ?? ' ') : (list.find((x) => x.type === 'CANCELLED')?.symbol ?? '-');
    void toggleBodyTask(at, { symbol });
  }

  /** `Space t r` (§9.3): the recurrence editor on a body task. */
  async function recurBodyTask(at: TaskPlace, anchor: HTMLElement | null): Promise<void> {
    if (readOnly) return void toasts.push(t.issue.readOnly, 'warn');
    const full = body;
    const mk = taskAtPlace(full, at);
    if (!mk) return void toasts.push(te.headless.taskGone, 'warn');
    const [{ openRecurrenceEditor }, { lineDates, planRecurrence }, { taskStatusCallAt }] = await Promise.all([import('../../lib/recurrence/open.ts'), import('../../lib/recurrence/task-write.ts'), import('../../lib/ops/tasks.ts')]);
    const addr = taskStatusCallAt(full, mk.box, {})?.args.task;
    if (!addr) return void toasts.push(tq.tasks.failed, 'warn');
    const line = full.slice(full.lastIndexOf('\n', mk.box) + 1).split('\n')[0] ?? '';
    const cur = lineDates(line);
    const r = await openRecurrenceEditor({ current: cur.current, due: cur.due, today: hdrToday, anchor });
    if (!r) return;
    const plan = planRecurrence(full, addr, r, { task_statuses: taskStatuses.ctx(p.vaultID) });
    if (!plan) return void toasts.push(tq.tasks.failed, 'warn');
    await recurWrite(plan.calls);
  }

  /** The panel's row-scoped commands (SPEC-QUADRO-VIVO §12, E18). */
  function panelCommand(cmd: string, r: PanelRow | null, args?: Record<string, unknown>): boolean {
    const kind = r?.kind ?? 'field';
    // An issue link chip (SPEC-PROJECTS §3.4; SPEC-KEYMAP panel `row: link`).
    const li = linkIndex(r);
    if (cmd.startsWith('link.item.')) {
      if (cmd === 'link.item.add') return openLinkBox({ mode: 'add' }), true;
      if (li < 0) return false;
      const l = linkRows[li]?.link ?? null;
      switch (cmd) {
        case 'link.item.open':
          r?.el.click();
          return true;
        case 'link.item.copy':
          return copyLink(li), true;
        case 'link.item.retitle':
          if (l) openLinkBox({ mode: 'title', url: l.url, title: l.title ?? '' });
          return true;
        case 'link.item.remove':
          return removeLink(li), true;
      }
      return false;
    }
    switch (cmd) {
      case 'task.cycle':
        if (!r?.task) return false;
        void toggleBodyTask(r.task, { cycle: true });
        return true;
      case 'task.cancel':
        if (!r?.task) return false;
        cancelBodyTask(r.task);
        return true;
      case 'task.recurrence.edit':
        if (!r?.task) return false;
        void recurBodyTask(r.task, r.el);
        return true;
      case 'comment.new':
        return convLine?.open(true), true;
      case 'comment.sheet.toggle':
        return convLine?.toggle(), true;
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
          if (r.id === 'subissues') return (kidsOpen = !kidsOpen), true;
          return false;
        }
        // The body row's editor (SPEC-QUADRO-VIVO §11 "Reading first").
        if (kind === 'body' || kind === 'task' || !r) return panel.editBody(args?.mode === 'insert' || args?.mode === 'append' ? args.mode : 'normal'), true;
        if (kind === 'flow') return p.onsource?.(), true;
        return false;
      }
    }
    return false;
  }

  /** `a` adds a property, `d d` removes the one under the cursor
   *  (SPEC-PROPRIEDADES §9); the panel's own keys run first. */
  let dAt = 0;
  function propKeys(e: KeyboardEvent, i: number): boolean {
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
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
    // The `links` field row's `a` opens the paste box (the chips' keys come through panelCommand).
    if (pr?.kind === 'field' && pr.id === 'links' && linkKeys(e, -1)) return;
    if (propKeys(e, pr?.kind === 'field' ? fields.findIndex((f) => f.id === pr.id) : -1)) return;
    if (e.key === 'c' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const i = fields.findIndex((f) => f.id === 'cycle');
      if (i >= 0) {
        e.preventDefault();
        e.stopPropagation();
        start(i);
      }
      return;
    }
    if (e.key === 'i' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      e.stopPropagation();
      panel.editBody('insert');
    }
  }

  function panelLegend(kind: PanelRowKind): { mode: string; items: { keys: string; label: string }[] } {
    const k = tq.keys;
    const kl = t.links.keys;
    const cr = doc?.current() ?? null;
    const rowKeys =
      linkIndex(cr) >= 0 ? [{ keys: '⏎', label: kl.open }, { keys: 'y', label: kl.copy }, { keys: 'e', label: kl.title }, { keys: 'dd', label: kl.remove }, { keys: 'a', label: kl.add }]
      : cr?.kind === 'field' && cr.id === 'links' ? [{ keys: 'e a', label: kl.add }]
      : kind === 'task' ? [{ keys: 'x', label: k.status }, { keys: 'X', label: k.cancel }, { keys: '␣tr', label: k.repeat }]
      : kind === 'note' || kind === 'action' ? [{ keys: '⏎', label: k.open }]
      : kind === 'flow' ? [{ keys: 'x ⏎', label: k.move }]
      : kind === 'body' ? [{ keys: 'e ⏎', label: k.edit }]
      : [{ keys: 'e', label: k.edit }, { keys: 'a', label: tpr.legendAdd }, { keys: 'dd', label: tpr.legendRemove }, { keys: 'x', label: k.done }];
    return { mode: k.panelMode, items: [{ keys: 'j k', label: k.row }, ...rowKeys, { keys: '␣vp', label: k.props }, { keys: 'i', label: k.text }, { keys: kind === 'field' ? 'C' : 'c', label: k.comment }, { keys: '␣vc', label: tn.keys.mode }, { keys: 'u', label: k.undo }, { keys: 'Esc', label: k.close }] };
  }

  let gPending = false;
  function onkey(e: KeyboardEvent): void {
    if (e.defaultPrevented || editing) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if ((e.target as HTMLElement).closest('input, select, textarea, a[href], .ip-body') || heldOnce(e)) return;
    if (propsChord(e)) return;
    const onLinks = gridOpen && fields[cur]?.id === 'links';
    if (onLinks && linkKeys(e, linkCur)) return;
    if (propKeys(e, gridOpen ? cur : -1)) return;
    const g = gPending;
    gPending = false;
    const v = visible.indexOf(cur);
    switch (e.key) {
      case 'j':
        if (onLinks && linkCur < linkRows.length - 1) linkCur++;
        else if (gridOpen) {
          cur = visible[Math.min(visible.length - 1, v + 1)] ?? cur;
          linkCur = -1;
        }
        break;
      case 'k':
        if (onLinks && linkCur > -1) linkCur--;
        else if (gridOpen) {
          cur = visible[Math.max(0, v - 1)] ?? cur;
          linkCur = -1;
        }
        break;
      case 'e':
      case 'Enter':
        if (gridOpen && v >= 0) start(cur);
        else toggleGrid();
        break;
      case 'Escape':
        if (!gridOpen) return;
        toggleGrid();
        break;
      case 'C':
        convLine?.open(true);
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

  const onLinksRow = $derived(gridOpen && fields[cur]?.id === 'links');
  const linkLegend = $derived(onLinksRow ? (linkCur >= 0 ? [{ keys: '⏎', label: t.links.keys.open }, { keys: 'y', label: t.links.keys.copy }, { keys: 'e', label: t.links.keys.title }, { keys: 'dd', label: t.links.keys.remove }, { keys: 'a', label: t.links.keys.add }] : [{ keys: 'e a', label: t.links.keys.add }]) : null);
  const legend = $derived(linkLegend ? { mode: t.issue.legendMode, items: [{ keys: 'j k', label: t.issue.fieldsKey }, ...linkLegend] } : { mode: t.issue.legendMode, items: [...(gridOpen ? [{ keys: 'j k', label: t.issue.fieldsKey }, { keys: 'e ⏎', label: t.issue.edit }] : [{ keys: '␣vp ⏎', label: tq.keys.props }]), { keys: 'a', label: tpr.legendAdd }, { keys: 'dd', label: tpr.legendRemove }, { keys: '␣vc C', label: tn.keys.mode }, { keys: 'gp', label: t.issue.openProject }, { keys: 'i', label: t.issue.markdown }] });
  const closed = $derived(!!row && categoryClosed(row.category));
  /** The grid's rows: set properties only (§11.1); `a` adds the others. */
  const visible = $derived(fields.flatMap((f, i) => (f.empty && !(f.id === 'links' && linkBox) ? [] : [i])));
  /** The quiet line shows no links in v1 (SPEC-PROJECTS §3.4). */
  const lineFields = $derived(visible.filter((i) => fields[i].id !== 'links'));
  const tasks = $derived.by(() => {
    const x = hdrStats?.tasks;
    return x ? { total: x.done + x.doing + x.todo, done: x.done, doing: x.doing, late: x.late } : { total: 0, done: 0, doing: 0, late: 0 };
  });
  const pline = $derived(compose({ today: hdrToday, closed, props: lineFields.map((i) => ({ key: fields[i].id, type: fields[i].desc.type, value: fields[i].value })), tasks }));
  const lineKeys = $derived(lineFields.map((i) => ({ key: fields[i].id, label: fields[i].label })));
  const statusOf = (id: string): { name: string; color: string } => {
    const st = reg?.status(id) ?? null;
    return { name: st?.name ?? id, color: stageInk(st) };
  };
  /** The grid's `Caminho`: the trail's last stops (ops/trail.ts). */
  const path = $derived.by(() => {
    const v = trailDisplay(flowList, fm.trail);
    if (!v || v.shown.length < 2) return null;
    return { before: v.before, stops: v.shown.map((id, i) => ({ name: reg?.status(id)?.name ?? id, ret: i > 0 && v.return_hops[i - 1] })) };
  });
  /** The cycles a close carried this issue out of (`carried`, op-owned, read-only; §3.3). */
  const carriedFrom = $derived.by(() => {
    const raw = Array.isArray(fm.carried) ? fm.carried : typeof fm.carried === 'string' ? [fm.carried] : [];
    return raw.map((v) => {
      const s = String(v).trim();
      const c = store.cycles.find((x) => x.path === s);
      return c?.title || stem(s.replace(/^\[\[|\]\]$/g, '').split('|')[0]);
    }).filter(Boolean);
  });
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
    <span class="pv-pill" style="--tone: {stageInk(st)}" data-testid="issue-prop-status"><StageIcon icon={stageIcon(st)} size={10} />{st?.name ?? String(f.value)}</span>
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
  {#if f.desc.type === 'links'}
  <div class="pr pr-links" class:cur={cursor && linkCur < 0} data-prow="field" data-prow-id="links" data-type="links" data-testid="issue-prop">
    <button type="button" class="pl pl-btn" tabindex="-1" onclick={() => start(i)} title={t.links.add} aria-label={t.links.add}>{f.label}</button>
    <div class="pv-links"><IssueLinks rows={linkRows} cursor={cursor ? linkCur : -1} panelRows={inPanel} box={linkBox} onsubmit={submitLink} oncancel={closeLinkBox} /></div>
  </div>
  {:else}
  <div class="pr" class:empty={f.empty} class:cur={cursor} class:ro={f.desc.readonly || readOnly} data-prow="field" data-prow-id={f.id} data-type={f.desc.type} data-testid="issue-prop">
    <span class="pl" title={f.builtin ? undefined : `${f.label} · ${tpr.types[f.desc.type]}`}>{f.label}</span>
    <button type="button" class="pv" tabindex="-1" onclick={(e) => start(i, e.currentTarget)} title={f.desc.type === 'date' || f.desc.type === 'datetime' ? String(f.value ?? '') : f.label}>{@render valueView(f)}</button>
  </div>
  {/if}
{/snippet}

{#snippet addRow()}
  {#if row && !readOnly}<button type="button" class="pr-add" data-prow="action" data-prow-id="prop-add" onclick={(e) => addProp(e.currentTarget)} data-testid="prop-add">{tn.props.add}</button>{/if}
{/snippet}

{#snippet line(rowed: boolean)}
  <PropLine line={pline} today={hdrToday} status={statusOf} keys={lineKeys} {tasks} row={rowed} onopen={openGrid} />
{/snippet}

<!-- The open grid (§11.1): set rows, `Caminho`, `Sub-issues`, `+ propriedade`. -->
{#snippet grid()}
  <div class="ip-grid" use:gridIn aria-label={tq.panel.props} data-testid="prop-grid">
    {#each visible as i (fields[i].id)}{@render propRow(fields[i], i, !inPanel && i === cur)}{/each}
    {#if path}
      <div class="pr ro" data-prow="field" data-prow-id="path" data-testid="prop-path">
        <span class="pl">{tn.props.path}</span>
        <span class="pv-path">{#if path.before}<span class="none">… </span>{/if}{#each path.stops as s, k (k)}{#if k}<span class="none" class:ret={s.ret}>{s.ret ? ' ↺ ' : ' → '}</span>{/if}{s.name}{/each}</span>
      </div>
    {/if}
    {#if carriedFrom.length}
      <div class="pr ro" data-prow="field" data-prow-id="carried" data-testid="prop-carried">
        <span class="pl">{tcy.issue.carriedFrom}</span>
        <span class="pv-path">{carriedFrom.join(' · ')}</span>
      </div>
    {/if}
    {#if kids.length}
      <div class="pr" data-prow="field" data-prow-id="subissues" data-testid="prop-subissues">
        <span class="pl">{tn.props.subissues}</span>
        <button type="button" class="pv" tabindex="-1" aria-expanded={kidsOpen} onclick={() => (kidsOpen = !kidsOpen)}>{fmt(t.issue.progress, { done: kids.filter((k) => k.category === 'done').length, leaves: kids.length })}</button>
      </div>
      {#if kidsOpen}
        <ul class="ip-kids">{#each kids as k (k.path)}<li><button type="button" data-prow={inPanel ? 'note' : undefined} data-prow-id={inPanel ? k.path : undefined} onclick={() => openPath(k.path)}><span class="kk">{k.key}</span> {k.title} <span class="ks" data-cat={k.category}>{reg?.status(k.status)?.name ?? k.status}</span></button></li>{/each}</ul>
      {/if}
    {/if}
    <div class="ip-gfoot">
      {@render addRow()}
      {#if row && !readOnly}<button type="button" class="ip-release" data-prow="action" data-prow-id="release" onclick={release} title={tp21.release.buttonTitle} data-testid="issue-release">{tp21.release.button}</button>{/if}
    </div>
  </div>
{/snippet}

{#if inPanel}
  <div class="ip-panel">
    <PanelDoc
      bind:this={doc}
      bind:root={panelRoot}
      testid="issue2-view"
      label={`${fmt(t.issue.aria, { key: row?.key ?? '' })} ${title}`}
      today={hdrToday}
      legend={panelLegend}
      oncommand={panelCommand}
      onunhandled={panelUnhandled}
      bodyRow
    >
      {#snippet head()}
        {@const ts = row ? issueStyle(row.type, reg?.types) : null}
        <PanelHead kicker={p.panelKicker ?? tq.panel.kicker} {title} key={row?.key ?? ''}>
          {#snippet icon()}{#if ts}<span title={reg?.type(row!.type)?.name ?? row!.type} data-testid="issue-type-chip"><NoteIcon kind={ts.icon} size={15} tone={ts.tone} dash={!!ts.unregistered} /></span>{/if}{/snippet}
          {#snippet controls()}
            {#if p.onsource && !readOnly}<button type="button" class="ui-btn ghost sm icon" onclick={() => p.onsource?.()} aria-label={tq.panel.edit} title={tq.panel.editTitle} data-testid="panel-edit-body">
              <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M3 13l.6-2.6L10.8 3.2a1.4 1.4 0 0 1 2 2L5.6 12.4z M9.8 4.2l2 2" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" /></svg>
            </button>{/if}
            {#if p.paneControls}{@render p.paneControls()}{/if}
          {/snippet}
        </PanelHead>
      {/snippet}
      {#snippet props(open: boolean, inRail: boolean)}
        {#if inRail}{@render grid()}
        {:else}
          {#if store.error && !row}<p class="ip-err" role="alert">{store.error}</p>{/if}
          {#if !fields.length && store.loading}<p class="ip-load" aria-busy="true">{t.issue.loading}</p>{/if}
          {#if row}{#if open}{@render grid()}{:else}{@render line(true)}{/if}<PanelFlow status={row.status} {reg} {flowList} trail={fm.trail} {readOnly} onmove={moveTo} />{/if}
        {/if}
      {/snippet}
      {#snippet main()}
        {@const Editor = p.bodyEditor!}
        <Editor vaultID={p.vaultID} noteID={p.noteID} {body} {readOnly} {title} reading={readingView} notes={paneNotes} notePath={() => p.notePath} onfollow={(href, where) => p.openLink(href, where)} onleave={(b) => { if (b != null) body = b; else void reload(true); doc?.focusBody(); }} />
      {/snippet}
      {#snippet conv()}
        <ConversationLine bind:this={convLine} vaultID={p.vaultID} noteID={p.noteID} {body} {me} {readOnly} row compose={panel.compose} onlink={p.onlink} scroller={panelRoot?.querySelector<HTMLElement>('.pd-scroll') ?? null} onchanged={() => void reload(true)} />
      {/snippet}
    </PanelDoc>
  </div>
{:else}
<!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_no_noninteractive_tabindex -->
<section class="ip" data-conv-host data-space-leader bind:this={root} bind:clientWidth={paneWidth} tabindex="0" onkeydown={onkey} use:legendWhileFocused={legend} aria-label={`${fmt(t.issue.aria, { key: row?.key ?? '' })} ${title}`} data-testid="issue2-view">
  <header class="ip-bar">
    {#if row}
      <!-- Type icon + chip (SPEC-CORES-TIPOS §5.3); the key stays ink. -->
      {@const ts = issueStyle(row.type, reg?.types)}
      {@const filled = isStrongTone(ts.tone) && editorSettings.value.kindTones ? toneVar(ts.tone) : null}
      <span class="ip-type" class:filled={!!filled} style={filled ? `--chip: ${filled}; --chip-ink: ${toneInk(ts.tone)}` : undefined} data-testid="issue-type-chip"><NoteIcon kind={ts.icon} size={12} tone={filled ? null : ts.tone} dash={!!ts.unregistered} />{reg?.type(row.type)?.name ?? row.type}</span>
      <span class="ip-key">{row.key}</span>
    {/if}
    <span class="ip-sp"></span>
    {#if p.onsource}<button type="button" class="ui-btn ghost sm" onclick={() => p.onsource?.()} title={t.issue.editMarkdown}>{t.issue.note}</button>{/if}
    {#if p.paneControls}{@render p.paneControls()}{/if}
  </header>
  <div class="ip-cols">
    <div class="ip-scroll" bind:this={scrollEl}>
      <article class="ip-page">
        <h1 class="ip-title">{title}</h1>
        {#if store.error && !row}<p class="ip-err" role="alert">{store.error}</p>{/if}
        {#if row}
          <!-- A whole note has no flow line (§11.1): the panel's only. -->
          <div class="ip-props">{#if gridOpen && !rail}{@render grid()}{:else}{@render line(false)}{/if}</div>
        {:else if store.loading}
          <p class="ip-load" aria-busy="true">{t.issue.loading}</p>
        {/if}
        <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
        <div class="ip-body rendered lumi-prose" onclick={bodyClick}>{@html html}</div>
      </article>
    </div>
    {#if rail && row}<aside class="ip-rail" aria-label={tq.panel.props} data-testid="issue-props-rail">{@render grid()}</aside>{/if}
  </div>
  <div class="ip-conv">
    <ConversationLine bind:this={convLine} vaultID={p.vaultID} noteID={p.noteID} {body} {me} {readOnly} scroller={scrollEl} onlink={p.onlink} onchanged={() => void reload(true)} />
  </div>
</section>
{/if}

{#if editing && Editor && edDesc}
  {#key editing}
    <!-- Its kind can change meanwhile (one person becomes two): opened again. -->
    {#key edDesc.type + (edDesc.multi ? '+' : '')}
      <Editor desc={edDesc ?? FALLBACK_DESC} label={editing?.adding ? tpr.addKey : (edField?.label ?? editing?.id ?? '')} value={editing?.adding ? null : edValue} today={hdrToday} anchor={editing?.anchor ?? null} items={edItems} allowNew={edAllowNew} validate={editing?.adding ? validateKey : undefined} placeholder={editing?.adding ? tpr.addHint : undefined} oncommit={onEditorCommit} oncancel={cancelEdit} />
    {/key}
  {/key}
{/if}

{#snippet readingView()}
  {#if shownSrc.trim()}
    <div class="ip-pbody lumi-prose">
      <MarkdownView {blocks} source={shownSrc} rise={false} compactEmbeds statusSet={taskStatuses.set(p.vaultID)} onlink={p.onlink} ontoggletask={readOnly ? undefined : (at, c) => void toggleBodyTask(at, c)} ontaskrecurrence={readOnly ? undefined : (at, box) => void recurBodyTask(at, box)} />
    </div>
  {:else}
    <p class="ip-empty">{tq.panel.emptyBody}</p>
  {/if}
{/snippet}

<style>
  .ip-type { display: inline-flex; align-items: center; gap: 4px; font-size: 11px; color: var(--ink-2, var(--ink-1)); white-space: nowrap; }
  .ip-type.filled { padding: 0 6px; border-radius: 8px; background: var(--chip); color: var(--chip-ink); font-weight: 600; }
  .ip { display: flex; flex-direction: column; height: 100%; min-height: 0; outline: none; background: var(--surface-0); --qc-bg: var(--surface-0); position: relative; }
  .ip-bar { display: flex; align-items: center; gap: var(--sp-2); min-height: 36px; padding: 3px 8px 3px 14px; box-sizing: border-box; border-bottom: 1px solid var(--hairline); font-size: var(--text-sm); }
  .ip-key { font-family: var(--font-mono); font-size: var(--text-xs); color: var(--accent-ink, var(--accent)); background: var(--accent-wash); border-radius: 5px; padding: 1px 6px; }
  .ip-sp { flex: 1; }
  .ip-cols { flex: 1; min-height: 0; display: flex; }
  .ip-rail { flex: 0 0 280px; min-height: 0; overflow: auto; padding: var(--sp-4) var(--sp-3); box-sizing: border-box; border-left: 1px solid var(--hairline); }
  .ip-props { display: grid; gap: 6px; margin: 0 0 var(--sp-4); }
  .ip-scroll { flex: 1; min-width: 0; min-height: 0; overflow: auto; padding: var(--sp-5) clamp(var(--sp-4), 3vw, var(--sp-6)) var(--sp-7); }
  .ip-page { max-width: calc(var(--md-measure) + 2px); margin: 0 auto; }
  /* The conversation line sits under the page's column. */
  .ip-conv { flex: none; --qc-pad: 0px; padding: 0 clamp(var(--sp-4), 3vw, var(--sp-6)); }
  .ip-conv > :global(.qc) { max-width: calc(var(--md-measure) + 2px); margin: 0 auto; }
  .ip-panel { position: relative; height: 100%; min-height: 0; background: var(--surface-1, var(--surface-0)); --qc-bg: var(--surface-1, var(--surface-0)); }
  /* The open grid (SPEC-PROPRIEDADES §7, SPEC-QUADRO-VIVO §11.1): two
     aligned columns; hover shows the affordance only. */
  .ip-grid { display: grid; gap: 0; }
  .pr { display: grid; grid-template-columns: 9ch minmax(0, 1fr); align-items: baseline; gap: 8px; min-height: 28px; padding: 3px 6px; box-sizing: border-box; width: 100%; border-radius: 6px; font-size: 13px; color: var(--ink-1, var(--color-text)); }
  .pr .pl { font-size: 12px; color: var(--ink-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pl-btn { all: unset; cursor: pointer; }
  .pv-links { min-width: 0; }
  .pv { all: unset; cursor: pointer; justify-self: start; line-height: 1.45; display: inline-flex; flex-wrap: wrap; align-items: center; gap: 3px 5px; min-width: 0; max-width: 100%; border-radius: 5px; padding: 0 3px; margin: 0 -3px; transition: background-color 120ms var(--ease, ease-out); }
  .pr:not(.ro) .pv:hover { background: var(--surface-2); }
  .pr.ro .pv { cursor: default; }
  .pv:focus-visible { box-shadow: var(--focus-ring); }
  .pv-path { font-size: 12.5px; color: var(--ink-2); }
  .pv-path .ret { color: var(--color-warning); }
  .ip-gfoot { display: flex; gap: var(--sp-3); align-items: center; padding-top: 2px; }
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
  .ip-kids { list-style: none; margin: 0 0 4px; padding: 0 0 0 calc(9ch + 14px); }
  .ip-kids li button { all: unset; cursor: pointer; display: flex; gap: 8px; padding: 3px 4px; font-size: var(--text-sm); width: 100%; box-sizing: border-box; border-radius: var(--radius); }
  .ip-kids li button:hover, .ip-kids li button:focus-visible { background: var(--surface-2); }
  .kk { font-family: var(--font-mono); font-size: 11px; color: var(--ink-3); }
  .ks { margin-left: auto; font-size: 11px; color: var(--ink-3); }
  .ip-body { outline: none; }
</style>
