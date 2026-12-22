// "Quadro vivo" (docs/SPEC-QUADRO-VIVO.md) on the web: what a flow board
// and its floating panel read about each issue that the index rows do not
// carry yet: task progress (§6), overdue (§7), comments (§10) and the
// stage history `trail` (§5). Computed from the note itself, never written.
// Rows that already carry `tasks` (QV1 servers) skip the body read for the
// counts. Bodies load lazily, four at a time, keyed by `updated_at`, so a
// board paints first and the chips arrive after. Lazy chunk (projects).

import { loadNote } from '../note-content.ts';
import { taskStatuses } from '../task-statuses.svelte.ts';
import { taskProgress } from '../ops/progress.ts';
import { parseComments } from '../ops/comments.ts';
import type { IssueStatus } from '../ops/core.ts';
import { toneText, toneVar, validTone } from '../tones.ts';

export interface TaskCountsLite {
  done: number;
  doing: number;
  todo: number;
  canceled: number;
  total: number;
  late: number;
}

export interface IssueStats {
  tasks: TaskCountsLite;
  /** The first open task: its 1-based line and the symbol a click leads to. */
  next: { line: number; from: string; to: string } | null;
  comments: { total: number; open: number };
  /** The stored `trail` frontmatter value (null when none). */
  trail: unknown;
  returns: number;
  /** The note's text when this was read (body only). */
  body: string;
  updatedAt: string;
}

function todayLocal(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** The `returns` count of a stored trail (0 when absent or unparsable). */
export function trailReturns(trail: unknown): number {
  if (!trail || typeof trail !== 'object') return 0;
  const n = Number((trail as { returns?: unknown }).returns);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** Stats of one note text (frontmatter value `trail` passed apart). */
export function statsOf(body: string, trail: unknown, vaultID: string | null, today = todayLocal(), updatedAt = ''): IssueStats {
  const p = taskProgress(body, taskStatuses.ctx(vaultID), today);
  const { threads } = parseComments(body);
  let total = 0;
  let open = 0;
  for (const th of threads) {
    total += 1 + th.replies.length;
    if (!th.resolved) open++;
  }
  return {
    tasks: { done: p.done, doing: p.doing, todo: p.todo, canceled: p.canceled, total: p.total, late: p.late },
    next: p.next ?? null,
    comments: { total, open },
    trail: trail ?? null,
    returns: trailReturns(trail),
    body,
    updatedAt,
  };
}

class IssueStatsCache {
  /** noteID → stats (reactive: cards re-render as reads land). */
  byNote = $state.raw<Record<string, IssueStats>>({});
  /** The day the late counts were computed for (rollover recomputes). */
  today = $state(todayLocal());
  private queue: { vaultID: string; noteID: string; at: string }[] = [];
  private inflight = new Set<string>();
  private running = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  get(noteID: string | undefined): IssueStats | null {
    return noteID ? (this.byNote[noteID] ?? null) : null;
  }

  /** Ask for a note's stats (no-op when fresh). */
  want(vaultID: string, noteID: string, updatedAt: string): void {
    const have = this.byNote[noteID];
    if ((have && have.updatedAt === updatedAt) || this.inflight.has(noteID)) return;
    this.inflight.add(noteID);
    this.queue.push({ vaultID, noteID, at: updatedAt });
    this.pump();
    this.armRollover();
  }

  /** Paint new stats at once (an optimistic write or a fresh body). */
  put(noteID: string, s: IssueStats): void {
    this.byNote = { ...this.byNote, [noteID]: s };
  }

  private pump(): void {
    while (this.running < 4 && this.queue.length) {
      const job = this.queue.shift()!;
      this.running++;
      void loadNote(job.vaultID, job.noteID)
        .then((r) => {
          const fm = (r.content.frontmatter ?? {}) as Record<string, unknown>;
          this.put(job.noteID, statsOf(r.content.body ?? '', fm.trail, job.vaultID, this.today, job.at));
        })
        .catch(() => {
          /* offline: the card shows what the row has */
        })
        .finally(() => {
          this.running--;
          this.inflight.delete(job.noteID);
          this.pump();
        });
    }
  }

  /** One timer at the next local midnight recomputes `late` (§7): no polling. */
  private armRollover(): void {
    if (this.timer || typeof window === 'undefined') return;
    const now = new Date();
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.today = todayLocal();
      const out: Record<string, IssueStats> = {};
      for (const [id, s] of Object.entries(this.byNote)) out[id] = statsOf(s.body, s.trail, null, this.today, s.updatedAt);
      this.byNote = out;
      this.armRollover();
    }, next.getTime() - now.getTime());
  }
}

export const issueStats = new IssueStatsCache();

// ---- tones (SPEC-QUADRO-VIVO §2.3) ------------------------------------------

const CATEGORY_TONE: Record<string, string> = { backlog: 'muted', todo: 'muted', active: 'accent', done: 'success', canceled: 'muted' };

/** A stage's tone name: its registry tone, else its category's default. */
export function stageTone(s: Pick<IssueStatus, 'tone' | 'category'> | null | undefined): string {
  if (s?.tone && validTone(s.tone)) return s.tone;
  return CATEGORY_TONE[s?.category ?? 'todo'] ?? 'muted';
}

/** The CSS colour of a stage (a theme variable, never a hex). */
export function stageColor(s: Pick<IssueStatus, 'tone' | 'category'> | null | undefined): string {
  return toneVar(stageTone(s)) ?? 'var(--ink-3)';
}

/** The same where the colour is text (a pill, the quiet line). */
export function stageInk(s: Pick<IssueStatus, 'tone' | 'category'> | null | undefined): string {
  return toneText(stageTone(s)) ?? 'var(--ink-3)';
}

/** The status icon token of a stage (SPEC-QUADRO-VIVO §3: status icons, not kind icons). */
export function stageIcon(s: Pick<IssueStatus, 'icon' | 'category'> | null | undefined): 'dashed' | 'circle' | 'half' | 'cross' | 'check' {
  const i = s?.icon;
  if (i === 'dashed' || i === 'circle' || i === 'half' || i === 'cross' || i === 'check') return i;
  switch (s?.category) {
    case 'backlog':
      return 'dashed';
    case 'active':
      return 'half';
    case 'done':
      return 'check';
    case 'canceled':
      return 'cross';
    default:
      return 'circle';
  }
}
