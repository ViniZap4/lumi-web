// The project view's state (SPEC-PROJECTS-V2 §6, §7): the rows of one
// project's scope (or the overview's), the project / cycle / release notes,
// the book's registries, the offline Pendente queue and the writes with
// their optimistic paint, journal (`u` / `Ctrl-r`) and changeset undo.
//
// Every write goes through the executor (frontmatter is outside the CRDT:
// SPEC-PROJECTS-V2 §6.1). Lazy chunk only.

import { whenIdle } from '../../views/vault/lazy.svelte.ts';
import { toasts, UNDO_TOAST_MS } from '../toasts.svelte.ts';
import { inTime } from '../api.ts';
import { fmt } from '../i18n/core.svelte.ts';
import type { OpCallWire } from '../ops-wire.ts';
import { parseCaptureLabels, type IssueRegistry } from '../ops/projects2-parse.ts';
import { foldStatus } from '@lumi/lfm/status';
import t from '../i18n/catalog/projects2.ts';
import { loadBookModel, type BookModel } from './p2book.ts';
import { P2Error, readProjects, readRoadmap, write } from './p2api.ts';
import { cachedRows, syncIssueIndex } from './issue-index.ts';
import { kinds } from '../kind-index.svelte.ts';
import { currentCycles, type MatchCtx } from './filter.ts';
import { addPending, dropPending, dropUnowned, loadPending, markPending, newPending, shownPending, sweepUnowned, unownedCaptures, type PendingCapture } from './pending.ts';
import { neverRan } from '../refusal.ts';
import { again, going, notSent, reach, sendEach } from '../send-waiting.ts';
import { accounts } from '../accounts.svelte.ts';
import { books } from '../books.svelte.ts';
import { offline } from '../offline.svelte.ts';
import { placeRank, sortRows } from './rows.ts';
import type { Others } from './others.ts';
import type { Journal, Press, UndoLog, UndoSteps } from './undo-steps.ts';
import type { CycleNote, ProjectNote, ReleaseNote, Row } from './types.ts';

export interface MutateOpts {
  calls: OpCallWire[];
  label: string;
  /** Optimistic paint: the rows after the write (the old rows come back on failure). */
  optimistic?: (rows: Row[]) => Row[];
  /** Merge the executor's result into the rows (a move returns its rank). */
  onResult?: (result: unknown, rows: Row[]) => Row[];
  /** Writes sharing a group key join the journal's top entry: one `u` reverts them all. */
  group?: string;
}

const stem = (p: string): string => (p.split('/').pop() ?? p).replace(/\.md$/, '');

function todayLocal(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export class ProjectsStore2 {
  rows = $state.raw<Row[]>([]);
  projects = $state.raw<ProjectNote[]>([]);
  cycles = $state.raw<CycleNote[]>([]);
  releases = $state.raw<ReleaseNote[]>([]);
  today = $state(todayLocal());
  model = $state.raw<BookModel | null>(null);
  loading = $state(true);
  error = $state<string | null>(null);
  /** The rows on screen are the last ones saved on this device. */
  offline = $state(false);
  /** The account that holds the book now: a capture is its author's. */
  private scope = $derived.by(() => offline.scopeForVault(this.vaultID));
  /** Its captures to send (every change to the queue sets `queued`). */
  pending = $derived.by(() => (offline.queued, this.scope ? shownPending(this.scope, this.vaultID) : []));
  /** Captures of this book by nobody known, to export or discard: only
   *  while its account may open it (signed in, not revoked). */
  orphans = $derived.by(() => {
    void offline.queued;
    const b = books.bookForVault(this.vaultID);
    const may = b && accounts.get(books.accountKeyOf(b))?.status === 'ok' && !books.isGone(this.vaultID);
    return may ? unownedCaptures(this.vaultID) : null;
  });
  /** Bumped when rows change (views re-derive). */
  rev = $state(0);
  /** Paths of issues created or moved by this view (slide-in / flash). */
  fresh = $state.raw<ReadonlySet<string>>(new Set());
  me = '';
  /** The last `rule_warnings` an `issue.create` reported (SPEC-PROJECTS-V2 §3.6). */
  ruleWarnings = $state.raw<string[]>([]);

  /** What `u` and `Ctrl-r` go over (undo-steps.ts, lazy). */
  private readonly log: UndoLog = {
    vaultID: () => this.vaultID,
    scope: () => this.scope,
    journal: [],
    redone: [],
    undoing: null,
    writing: new Set(),
    begun: 0,
    reload: () => void this.reload(),
    offer: (...a) => this.offer(...a),
  };
  private steps: Promise<UndoSteps> | null = null;
  private ctl: AbortController | null = null;
  private flushing: Promise<void> | null = null;
  private closed = false;
  private gen = 0;
  /** A card is in the hand, or a write is on its way: what comes in from the
   *  others waits, so it neither takes the card away nor paints over the write. */
  private held = false;
  private late: Row[] | null = null;
  /** Tells of moves that meet (others.ts). */
  others: Others | null = null;

  constructor(
    readonly vaultID: string,
    /** The project note (or the overview) this view shows. */
    readonly project: string,
    me: string,
  ) {
    this.me = me;
    sweepUnowned();
  }

  get reg(): IssueRegistry {
    return this.model!.reg;
  }

  get overview(): boolean {
    return this.projects.find((p) => p.path === this.project)?.overview === true;
  }

  get current(): ProjectNote | null {
    return this.projects.find((p) => p.path === this.project) ?? null;
  }

  get byPath(): Map<string, Row> {
    return new Map(this.rows.map((r) => [r.path, r]));
  }

  matchCtx(): MatchCtx {
    const cy = currentCycles(this.cycles, this.today);
    return {
      me: this.me,
      today: this.today,
      reg: this.reg,
      byPath: this.byPath,
      projects: new Map(this.projects.map((p) => [p.path, p])),
      cycles: new Map(this.cycles.map((c) => [c.path, c])),
      releases: new Map(this.releases.map((r) => [r.path, r])),
      current: cy.current,
      next: cy.next,
    };
  }

  // ---- reads ---------------------------------------------------------------

  async init(): Promise<void> {
    this.loading = true;
    this.model = await loadBookModel(this.vaultID);
    if (this.model && !this.model.stale) kinds.configure(this.vaultID, { issue_types: this.model.types });
    await this.reload();
    this.loading = false;
    void this.flush();
    // The first `u` waits for nothing.
    whenIdle(() => void import('./undo-steps.ts').catch(() => {}));
  }

  /** The rows of this view out of the book's whole index. */
  private scoped(all: readonly Row[]): Row[] {
    if (this.project === 'all' || this.overview) return [...all];
    return all.filter((r) => r.projects.includes(this.project));
  }

  /** Re-reads the rows and the lists; the old ones stay on screen meanwhile.
   *  The persisted index (IndexedDB) paints first; the sync brings the delta
   *  (`issue.list {since}`), the full list when the server has no deltas. */
  async reload(): Promise<void> {
    this.ctl?.abort();
    const ctl = (this.ctl = new AbortController());
    const gen = ++this.gen;
    try {
      if (!this.rows.length) {
        const c = await cachedRows(this.vaultID);
        if (c?.length) kinds.learnIssues(this.vaultID, c);
        if (c?.length && gen === this.gen && !this.rows.length) {
          this.rows = sortRows(this.scoped(c));
          this.rev++;
        }
      }
      const projects = await readProjects(this.vaultID, ctl.signal);
      this.projects = projects;
      try {
        localStorage.setItem('lumi.p2.projects:' + this.vaultID, JSON.stringify(projects));
      } catch {
        /* quota or private mode */
      }
      const all = await syncIssueIndex(this.vaultID, this.reg, projects, ctl.signal);
      // Issue kinds for the explorer, tabs and links (SPEC-CORES-TIPOS §3.1).
      kinds.learnIssues(this.vaultID, all);
      if (ctl.signal.aborted || gen !== this.gen) return;
      this.offline = false;
      this.error = null;
      if (this.held || this.log.writing.size) this.late = all;
      else this.arrive(all);
      void this.lists(ctl.signal);
    } catch (e) {
      if (ctl.signal.aborted) return;
      const err = e as P2Error;
      if (err.offline && (await this.restore())) {
        this.offline = true;
        this.error = null;
      } else this.error = err.message ?? t.err.failed;
    }
  }

  private arrive(all: readonly Row[]): void {
    this.late = null;
    this.setRows(sortRows(this.scoped(all)));
    this.others?.arrived();
  }

  /** A card is lifted: the rows stay as they are until `letGo`. */
  hold(): void {
    this.held = true;
  }
  letGo(): void {
    this.held = false;
    if (this.late && !this.log.writing.size) this.arrive(this.late);
  }

  /** Cycles and releases (`roadmap.read`): optional, never blocks the view. */
  private async lists(signal: AbortSignal): Promise<void> {
    try {
      const r = await readRoadmap(this.vaultID, this.project, signal);
      if (signal.aborted) return;
      this.cycles = r.cycles;
      this.releases = r.releases;
      if (r.today) this.today = r.today;
    } catch {
      /* a server without them: the pickers show what the rows name */
    }
  }

  /** Offline: the persisted index (any book, any project of it). */
  private async restore(): Promise<boolean> {
    const c = await cachedRows(this.vaultID);
    if (!c?.length) return false;
    try {
      this.projects = JSON.parse(localStorage.getItem('lumi.p2.projects:' + this.vaultID) ?? '[]') as ProjectNote[];
    } catch {
      /* none */
    }
    this.rows = sortRows(this.scoped(c));
    this.rev++;
    return true;
  }

  destroy(): void {
    this.closed = true;
    this.ctl?.abort();
  }

  /** The note id behind a path is the pane's business; the cycle / release
   *  pickers list what the lists name plus what the rows reference. */
  cycleChoices(): CycleNote[] {
    const known = new Map(this.cycles.map((c) => [c.path, c]));
    for (const r of this.rows) if (r.cycle && !known.has(r.cycle)) known.set(r.cycle, { path: r.cycle, title: stem(r.cycle), status: 'planned' });
    return [...known.values()].filter((c) => c.status !== 'closed').sort((a, b) => (a.start ?? '').localeCompare(b.start ?? '') || a.title.localeCompare(b.title));
  }

  releaseChoices(): ReleaseNote[] {
    const known = new Map(this.releases.map((c) => [c.path, c]));
    for (const r of this.rows) if (r.release && !known.has(r.release)) known.set(r.release, { path: r.release, title: stem(r.release), status: 'open' });
    return [...known.values()].filter((c) => c.status !== 'released').sort((a, b) => (a.due ?? '~').localeCompare(b.due ?? '~') || a.title.localeCompare(b.title));
  }

  projectChoices(): ProjectNote[] {
    return this.projects.filter((p) => !p.overview && p.status !== 'archived');
  }

  // ---- writes --------------------------------------------------------------

  private setRows(rows: Row[]): void {
    this.rows = rows;
    this.rev++;
  }

  private mark(paths: string[]): void {
    this.fresh = new Set(paths);
    setTimeout(() => (this.fresh = new Set()), 700);
  }

  /** One request, one changeset: optimistic paint first, the old rows back on failure. */
  async mutate(o: MutateOpts): Promise<boolean> {
    this.log.begun++;
    this.others?.wrote(null);
    const p = this.writeOne(o);
    this.log.writing.add(p);
    try {
      return await p;
    } finally {
      this.log.writing.delete(p);
      // Read while this was on its way: it may not have this write yet.
      if (this.late && !this.held && !this.log.writing.size) void this.reload();
    }
  }

  private async writeOne(o: MutateOpts): Promise<boolean> {
    const before = this.rows;
    if (o.optimistic) this.setRows(sortRows(o.optimistic(before)));
    try {
      const r = await inTime((signal) => write(this.vaultID, o.calls, undefined, false, { signal }));
      if (o.onResult) {
        let rows = this.rows;
        for (const x of r.results) rows = o.onResult(x.result, rows);
        this.setRows(sortRows(rows));
      }
      const top = this.log.journal[this.log.journal.length - 1];
      if (r.changeset && o.group && top?.group === o.group && top !== this.log.undoing) {
        (top.earlier ??= []).push(top.changeset);
        top.changeset = r.changeset;
      } else if (r.changeset) {
        const j: Journal = { changeset: r.changeset, calls: o.calls, label: o.label, ...(o.group ? { group: o.group } : {}) };
        this.log.journal.push(j);
        this.log.redone = [];
        this.offer(j, o.label);
      } else toasts.push(o.label);
      this.late = null; // read before this write was in
      void this.reload();
      return true;
    } catch (e) {
      this.setRows(before);
      // It may be over a lost redo now.
      this.log.redone = this.log.redone.filter((x) => !x.sent);
      // The old rows are only as new as this write: the others went on.
      void this.reload();
      toasts.push((e as Error).message || t.err.failed, 'warn');
      return false;
    }
  }

  /** A toast with "Desfazer" for `j`, and only while it is the newest. */
  private offer(j: Journal, text: string, tone: 'info' | 'warn' = 'info', ms = UNDO_TOAST_MS): void {
    toasts.push(text, tone, ms, { label: t.undo.action, run: () => void this.press(j) });
  }

  /** What was going on at the press is noted now, before the chunk loads. */
  private press(what: Press['what']): Promise<void> {
    this.others?.wrote(null);
    const { writing, begun } = this.log;
    const p: Press = { what, at: Date.now(), scope: this.scope, writing: [...writing], begun };
    this.steps ??= import('./undo-steps.ts').then((m) => new m.UndoSteps(this.log));
    return this.steps.then((s) => s.press(p), () => {
      this.steps = null;
      toasts.push(t.err.failed, 'warn');
    });
  }

  /** `u`: reverts the last changeset of this view. */
  undo(): Promise<void> {
    return this.press('undo');
  }

  /** `Ctrl-r`: runs the last undone write again. */
  redo(): Promise<void> {
    return this.press('redo');
  }

  // ---- field edits (optimistic) ---------------------------------------------

  /** The row after `issue.set field=value` (what the executor will write). */
  patch(r: Row, field: string, value: unknown): Row {
    const n: Row = { ...r };
    switch (field) {
      case 'status': {
        const s = this.reg.status(String(value));
        if (!s) return r;
        n.status = s.id;
        n.category = s.category;
        if (s.category === 'done' || s.category === 'canceled') n.closed_at = n.closed_at ?? this.today;
        else delete n.closed_at;
        return n;
      }
      case 'type':
        n.type = String(value);
        return n;
      case 'title':
        n.title = String(value);
        return n;
      case 'priority':
      case 'assignee':
      case 'due':
      case 'start':
        if (value == null || value === '') delete (n as unknown as Record<string, unknown>)[field];
        else (n as unknown as Record<string, unknown>)[field] = String(value);
        return n;
      case 'est':
        if (value == null || value === '') delete n.est;
        else n.est = Number(value);
        return n;
      case 'cycle':
      case 'release':
      case 'parent':
        if (value == null || value === '') delete (n as unknown as Record<string, unknown>)[field];
        else (n as unknown as Record<string, unknown>)[field] = String(value);
        return n;
      case 'labels':
        n.labels = Array.isArray(value) ? (value as string[]) : applyDelta(r.labels ?? [], value as { add?: string[]; remove?: string[] });
        return n;
      case 'projects':
        n.projects = Array.isArray(value) ? (value as string[]) : applyDelta(r.projects, value as { add?: string[]; remove?: string[] });
        return n;
    }
    return r;
  }

  /** `issue.set` on one or many issues, as one request. */
  async setMany(rows: readonly Row[], field: string, value: unknown, label: string): Promise<boolean> {
    const paths = new Set(rows.map((r) => r.path));
    const ok = await this.mutate({
      calls: rows.map((r) => ({ op: 'issue.set', args: { issue: r.key || r.path, field, value } })),
      label,
      optimistic: (all) => all.map((r) => (paths.has(r.path) ? this.patch(r, field, value) : r)),
    });
    if (ok && field === 'status' && rows.length === 1) this.others?.wrote(rows[0]!.path, String(value));
    return ok;
  }

  /** `issue.move`: a status and / or a place (before / after an issue). */
  async move(row: Row, o: { status?: string; before?: Row; after?: Row }, label: string): Promise<boolean> {
    const args: Record<string, unknown> = { issue: row.key || row.path };
    if (o.status) args.status = o.status;
    if (o.before) args.before = o.before.key || o.before.path;
    if (o.after) args.after = o.after.key || o.after.path;
    const ok = await this.mutate({
      calls: [{ op: 'issue.move', args }],
      label,
      optimistic: (all) => {
        const cur = all.find((r) => r.path === row.path);
        if (!cur) return all;
        let n = o.status ? this.patch(cur, 'status', o.status) : cur;
        const rank = placeRank(all, n, { before: o.before?.path, after: o.after?.path });
        if (rank) n = { ...n, rank };
        this.mark([row.path]);
        return all.map((r) => (r.path === row.path ? n : r));
      },
      onResult: (res, all) => {
        const rk = (res as { rank?: string } | null)?.rank;
        return rk ? all.map((r) => (r.path === row.path ? { ...r, rank: rk } : r)) : all;
      },
    });
    if (ok && o.status) this.others?.wrote(row.path, o.status);
    return ok;
  }

  // ---- quick capture ----------------------------------------------------------

  /** Resolves a capture line to `issue.create` args (or the reason it cannot). */
  buildCapture(line: string, o: { after?: Row; parent?: Row } = {}): { args: Record<string, unknown> } | { error: string } {
    const c = parseCaptureLabels(line, this.model?.types, this.model?.reg.labels);
    if (!c.title.trim()) return { error: t.cap.noTitle };
    const choices = this.projectChoices();
    const projects: string[] = [];
    for (const name of c.projects) {
      const f = foldStatus(name);
      const hit = choices.find((p) => foldStatus(p.title) === f || foldStatus(stem(p.path)) === f);
      if (!hit) return { error: fmt(t.cap.unknownProject, { name }) };
      if (!projects.includes(hit.path)) projects.push(hit.path);
    }
    if (!projects.length) {
      if (this.overview) return { error: t.cap.projectRequired };
      projects.push(this.project);
    }
    const args: Record<string, unknown> = { title: c.title, projects };
    let parentKey = c.parent;
    if (o.parent && !parentKey) parentKey = o.parent.key;
    if (parentKey) args.parent = parentKey;
    let type = c.type;
    if (!type && o.parent) {
      const lvl = this.reg.level(o.parent.type).level;
      const def = this.reg.defaultType();
      type = def.level > lvl ? def.id : this.reg.types.filter((x) => x.level > lvl).sort((a, b) => a.level - b.level)[0]?.id;
    }
    if (type) args.type = type;
    if (c.priority) args.priority = c.priority;
    if (c.assignee) args.assignee = c.assignee === 'me' && this.me ? this.me : c.assignee;
    if (c.est != null) args.est = c.est;
    if (c.labels.length) args.labels = c.labels;
    if (o.after) args.after = o.after.key || o.after.path;
    return { args };
  }

  /** Creates an issue from a capture line. The line is kept, with the key it
   *  goes out with, until the server took it or refused it. */
  async capture(line: string, o: { after?: Row; parent?: Row } = {}): Promise<{ ok: boolean; error?: string; path?: string }> {
    const b = this.buildCapture(line, o);
    if ('error' in b) return { ok: false, error: b.error };
    const p = newPending(line, b.args);
    // A book that was wiped here (revoked, session over) keeps nothing.
    const scope = books.isGone(this.vaultID) ? null : this.scope;
    going.add(p.key);
    const kept = !!scope && addPending(scope, this.vaultID, p);
    let r: Awaited<ReturnType<typeof write>>;
    try {
      r = await this.create(p, this.scope);
    } catch (e) {
      going.delete(p.key);
      if (!scope) return { ok: false, error: (e as Error).message };
      const out = neverRan(e) ? { out: 0 } : {};
      if ((e as P2Error).refused) {
        const error = (e as Error).message;
        // The capture line has the text back, unless its view is gone or an
        // earlier try may have arrived: then it stays, with its key.
        if (!this.closed && neverRan(e)) dropPending(scope, this.vaultID, p.key);
        else markPending(scope, this.vaultID, p.key, { ...out, error });
        if (this.closed || neverRan(e)) return { ok: false, error };
        toasts.push(error, 'warn');
        return { ok: true };
      }
      // Kept for its author only, who must still be here to send it.
      if (accounts.list.some((a) => a.user_id && offline.scopeOfAccount(a) === scope)) markPending(scope, this.vaultID, p.key, out);
      else dropPending(scope, this.vaultID, p.key);
      if (!loadPending(scope, this.vaultID).some((x) => x.key === p.key)) return { ok: false, error: (e as Error).message };
      if (kept) toasts.push(t.store.queued);
      else toasts.push(t.store.queuedTab, 'warn');
      return { ok: true };
    }
    going.delete(p.key);
    if (scope) dropPending(scope, this.vaultID, p.key);
    const res = r.results[0]?.result as { path: string; key: string; rank?: string; rule_warnings?: string[] } | undefined;
    this.ruleWarnings = (res?.rule_warnings ?? []).map(String);
    if (this.ruleWarnings.length) toasts.push(this.ruleWarnings[0], 'warn');
    if (res) {
      this.setRows(sortRows([...this.rows, this.rowOf(b.args, res)]));
      this.mark([res.path]);
    }
    if (r.changeset) {
      this.log.begun++;
      this.log.journal.push({ changeset: r.changeset, calls: [{ op: 'issue.create', args: b.args }], label: t.store.created });
      this.log.redone = [];
    }
    toasts.push(res?.key ? fmt(t.store.createdKey, { key: res.key }) : t.store.created);
    void this.reload();
    return { ok: true, path: res?.path };
  }

  /** `as`: the account that wrote it. The request goes as whoever holds
   *  the book when it leaves, so that is looked at last. */
  private async create(p: PendingCapture, as: string | null) {
    await reach(this.vaultID);
    if (this.scope !== as) throw notSent();
    return inTime((signal) => write(this.vaultID, [{ op: 'issue.create', args: p.args }], p.key, false, { link: p.link, signal }));
  }

  private rowOf(args: Record<string, unknown>, res: { path: string; key: string; rank?: string }): Row {
    const st = this.reg.defaultStatus();
    const type = (args.type as string | undefined) ?? this.reg.defaultType().id;
    const r: Row = { path: res.path, key: res.key, title: String(args.title), type, status: st.id, category: st.category, rank: res.rank ?? '', projects: (args.projects as string[]) ?? [] };
    for (const k of ['priority', 'assignee', 'est', 'labels'] as const) if (args[k] != null) (r as unknown as Record<string, unknown>)[k] = args[k];
    return r;
  }

  /** Sends the Pendente captures (lib/send-waiting.ts), only as the account
   *  that wrote them. One the server may have had for a day is not sent
   *  again: its author looks for the issue and decides. */
  async flush(): Promise<void> {
    if (!this.scope || !this.pending.length) return;
    this.flushing ??= this.sendAll(this.scope).finally(() => (this.flushing = null));
    await this.flushing;
  }

  private async sendAll(scope: string): Promise<void> {
    const n = await sendEach<PendingCapture>({
      list: () => loadPending(scope, this.vaultID),
      here: () => this.scope === scope,
      send: (p) => this.create(p, scope),
      drop: (p) => dropPending(scope, this.vaultID, p.key),
      mark: (p, m) => markPending(scope, this.vaultID, p.key, m),
      lost: () => t.cap.lost,
      used: t.cap.lost,
      why: (e) => (e as Error).message,
    });
    if (n.stuck) toasts.push(t.cap.stuck, 'warn');
    if (n.sent) {
      toasts.push(t.store.sent);
      void this.reload();
    }
  }

  /** Something to send, and someone signed in to send it. */
  get waiting(): boolean {
    const b = books.bookForVault(this.vaultID);
    return !!b && accounts.get(books.accountKeyOf(b))?.status === 'ok' && this.pending.some((p) => !p.error);
  }

  /** "Tentar de novo": the same request, same key, after a run on its way. */
  async retryPending(key: string): Promise<void> {
    const p = this.pending.find((x) => x.key === key);
    if (this.scope && p) markPending(this.scope, this.vaultID, key, again(p));
    await this.flushing;
    await this.flush();
  }

  dropPending(key: string): void {
    if (this.scope) dropPending(this.scope, this.vaultID, key);
  }

  dropOrphans(): void {
    dropUnowned(this.vaultID);
  }
}

function applyDelta(cur: string[], d: { add?: string[]; remove?: string[] } | null | undefined): string[] {
  const out = cur.filter((x) => !(d?.remove ?? []).includes(x));
  for (const a of d?.add ?? []) if (!out.includes(a)) out.push(a);
  return out;
}
