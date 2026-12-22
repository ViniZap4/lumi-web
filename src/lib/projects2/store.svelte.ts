// The project view's state (SPEC-PROJECTS-V2 §6, §7): the rows of one
// project's scope (or the overview's), the project / cycle / release notes,
// the book's registries, the offline Pendente queue and the writes with
// their optimistic paint, journal (`u` / `Ctrl-r`) and changeset undo.
//
// Every write goes through the executor (frontmatter is outside the CRDT:
// SPEC-PROJECTS-V2 §6.1). Lazy chunk only.

import { toasts } from '../toasts.svelte.ts';
import { inTime } from '../api.ts';
import { revertOutcome, UNDO_TOAST_MS } from '../headless-undo.ts';
import { fmt } from '../i18n/core.svelte.ts';
import type { OpCallWire } from '../ops-wire.ts';
import { parseCaptureLabels, type IssueRegistry } from '../ops/projects2-parse.ts';
import { foldStatus } from '@lumi/lfm/status';
import t from '../i18n/catalog/projects2.ts';
import { loadBookModel, type BookModel } from './p2book.ts';
import { P2Error, readProjects, readRoadmap, UNANSWERED, write } from './p2api.ts';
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
import type { CycleNote, ProjectNote, ReleaseNote, Row } from './types.ts';

/** A press of `u` or `Ctrl-r` waits this long for the step before it. */
const STEP_WAIT_MS = 1000;

/** One write of a view, which waits for it up to `ANSWER_MS`. */
const send = (vaultID: string, calls: OpCallWire[]) => inTime((signal) => write(vaultID, calls, undefined, false, { signal }));

/** Says why a step did nothing, or not all of it. */
const no = (text: string, tone: 'info' | 'warn' = 'warn', ms?: number): false => (toasts.push(text, tone, ms), false);
const said = (e: unknown): false => no((e as Error).message || t.err.failed);

interface Journal {
  changeset: string;
  calls: OpCallWire[];
  label: string;
  /** One gesture over several requests (a paged `cycle.close`): the group's key and
   *  the earlier changesets, oldest first; undo reverts newest first. */
  group?: string;
  earlier?: string[];
  /** Some of it went back only in part. */
  partly?: boolean;
}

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

  private journal: Journal[] = [];
  private redone: Journal[] = [];
  /** The entry being undone: no page joins it meanwhile. */
  private undoing: Journal | null = null;
  /** Undo and redo run one at a time; whether the last one did all of it. */
  private steps: Promise<boolean> = Promise.resolve(true);
  private stepping = 0;
  /** When the step now running began. */
  private began = 0;
  /** Writes with no answer yet (`mutate`), and whether each was saved. */
  private writing = new Set<Promise<boolean>>();
  private ctl: AbortController | null = null;
  private flushing: Promise<void> | null = null;
  private closed = false;
  private gen = 0;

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
      this.rows = sortRows(this.scoped(all));
      this.offline = false;
      this.error = null;
      this.rev++;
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
    const p = this.writeOne(o);
    this.writing.add(p);
    try {
      return await p;
    } finally {
      this.writing.delete(p);
    }
  }

  private async writeOne(o: MutateOpts): Promise<boolean> {
    const before = this.rows;
    if (o.optimistic) this.setRows(sortRows(o.optimistic(before)));
    try {
      const r = await send(this.vaultID, o.calls);
      if (o.onResult) {
        let rows = this.rows;
        for (const x of r.results) rows = o.onResult(x.result, rows);
        this.setRows(sortRows(rows));
      }
      const top = this.journal[this.journal.length - 1];
      if (r.changeset && o.group && top?.group === o.group && top !== this.undoing) {
        (top.earlier ??= []).push(top.changeset);
        top.changeset = r.changeset;
      } else if (r.changeset) {
        const j: Journal = { changeset: r.changeset, calls: o.calls, label: o.label, ...(o.group ? { group: o.group } : {}) };
        this.journal.push(j);
        this.redone = [];
        this.offer(j, o.label);
      } else toasts.push(o.label);
      void this.reload();
      return true;
    } catch (e) {
      this.setRows(before);
      if ((e as P2Error).code === UNANSWERED) void this.reload();
      return said(e);
    }
  }

  /** A toast with "Desfazer" for `j`, and only while it is the newest. */
  private offer(j: Journal, text: string, tone: 'info' | 'warn' = 'info', ms = UNDO_TOAST_MS): void {
    const run = (): Promise<void> =>
      this.step(async () => {
        const why = this.journal.includes(j) ? this.overtaken(j) : t.undo.nothing;
        return why ? no(why) : this.undoTop();
      });
    toasts.push(text, tone, ms, { label: t.undo.action, run: () => void run() });
  }

  /** Why `j` cannot be undone now: the server puts the old values back
   *  without looking, over what was written since. */
  private overtaken(j: Journal): string | null {
    return this.writing.size || this.journal[this.journal.length - 1] !== j ? t.undo.newer : null;
  }

  /** Runs `f` after the undo or redo before it and the writes on their way.
   *  A press that waited for the step before it, or that step not done whole,
   *  adds nothing: the person has not seen what it did. */
  private async step(f: () => Promise<boolean>): Promise<void> {
    const at = Date.now();
    const as = this.scope;
    const behind = this.stepping > 0;
    if (behind && at - this.began > STEP_WAIT_MS) return void toasts.push(t.undo.waiting, 'info');
    this.stepping++;
    const run = async (whole: boolean): Promise<boolean> => {
      if (behind && (!whole || Date.now() - at > STEP_WAIT_MS)) return false;
      this.began = Date.now();
      const saved = await Promise.all(this.writing);
      const why = this.scope !== as ? t.err.failed : saved.includes(false) ? t.undo.unsaved : null;
      return why ? no(why) : f();
    };
    if (!behind) this.began = at;
    this.steps = this.steps.then(run).catch(() => false).finally(() => this.stepping--);
    await this.steps;
  }

  /** `u`: reverts the last changeset of this view. */
  undo(): Promise<void> {
    return this.step(() => this.undoTop());
  }

  /** The entry keeps its place, with what is still applied, until all of it
   *  went back. */
  private async undoTop(): Promise<boolean> {
    const j = this.journal[this.journal.length - 1];
    if (!j) return no(t.undo.nothing, 'info');
    this.undoing = j;
    try {
      return await this.revertEntry(j);
    } finally {
      this.undoing = null;
      void this.reload();
    }
  }

  /** true: all of it went back. */
  private async revertEntry(j: Journal): Promise<boolean> {
    const why = () => this.overtaken(j);
    for (;;) {
      const stop = why();
      if (stop) return no(stop);
      const r = await revertOutcome(this.vaultID, j.changeset, why);
      if (r.how === 'none') {
        if (!r.again) return no(r.text);
        this.offer(j, r.text, 'warn', r.again);
        return false;
      }
      // Newest first.
      const older = j.earlier?.pop();
      if (older) j.changeset = older;
      const newest = !why();
      if (!older) this.journal = this.journal.filter((x) => x !== j);
      if (r.how === 'part') {
        // Not whole any more: it does not run again (`Ctrl-r`).
        j.partly = true;
        return no(r.text, 'warn', UNDO_TOAST_MS);
      }
      if (older) continue;
      if (j.partly) return toasts.push(t.undo.rest), true;
      // Run again over a newer write, it would replace that one.
      if (newest) this.redone.push(j);
      toasts.push(fmt(t.undo.undone, { what: j.label }));
      return true;
    }
  }

  /** `Ctrl-r`: re-applies the last undone write (a fresh request). */
  redo(): Promise<void> {
    return this.step(() => this.redoTop());
  }

  private async redoTop(): Promise<boolean> {
    const j = this.redone.pop();
    if (!j) return no(t.undo.nothingRedo, 'info');
    const as = this.scope;
    const done: string[] = [];
    const applied = () => this.journal.push({ ...j, changeset: done[done.length - 1], earlier: done.slice(0, -1) });
    try {
      const r = await send(this.vaultID, j.calls);
      if (r.changeset) done.push(r.changeset);
      // A paged group re-runs its pages (`next` → `after`).
      let next = j.group ? (r.results[0]?.result as { next?: string } | undefined)?.next : undefined;
      for (let i = 0; next && i < 40; i++) {
        // The next page would go as whoever holds the book now.
        if (this.scope !== as) throw new Error(t.err.failed);
        const calls = j.calls.map((c) => ({ ...c, args: { ...(c.args as object), after: next } }));
        const p = await send(this.vaultID, calls);
        if (p.changeset) done.push(p.changeset);
        next = (p.results[0]?.result as { next?: string } | undefined)?.next;
      }
      if (done.length) applied();
      toasts.push(fmt(t.undo.redone, { what: j.label }));
      return true;
    } catch (e) {
      // What did apply is one `u` away; undone, it can run again whole. Not
      // confirmed, it is not sent twice.
      if (done.length) applied();
      else if ((e as P2Error).code !== UNANSWERED) this.redone.push(j);
      return said(e);
    } finally {
      void this.reload();
    }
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
  setMany(rows: readonly Row[], field: string, value: unknown, label: string): Promise<boolean> {
    const paths = new Set(rows.map((r) => r.path));
    return this.mutate({
      calls: rows.map((r) => ({ op: 'issue.set', args: { issue: r.key || r.path, field, value } })),
      label,
      optimistic: (all) => all.map((r) => (paths.has(r.path) ? this.patch(r, field, value) : r)),
    });
  }

  /** `issue.move`: a status and / or a place (before / after an issue). */
  move(row: Row, o: { status?: string; before?: Row; after?: Row }, label: string): Promise<boolean> {
    const args: Record<string, unknown> = { issue: row.key || row.path };
    if (o.status) args.status = o.status;
    if (o.before) args.before = o.before.key || o.before.path;
    if (o.after) args.after = o.after.key || o.after.path;
    return this.mutate({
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
      this.journal.push({ changeset: r.changeset, calls: [{ op: 'issue.create', args: b.args }], label: t.store.created });
      this.redone = [];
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
