// A project board's live companion (projects v2 §2): the project's
// issues (issue.list) for the cards' chips, the sprint facts for the
// thin header bar, and the writes a project board routes through the
// executor (issue.create at the typed slot, issue.move across lanes,
// card.promote in batch). Lazy chunk: only project boards load it.

import { notes } from '../notes.svelte.ts';
import { listIssues, projectStatus, sprintStatus, type Issue, type ProjectStatus, type SprintStatus } from './api.ts';
import { issueOfCard } from './board-issues.ts';
import { createIssueAt, moveIssueCard, promoteCards } from './issue-ops.ts';
import t from '../i18n/catalog/projects.ts';

export class ProjectBoardModel {
  issues = $state.raw<Map<string, Issue>>(new Map());
  status = $state.raw<ProjectStatus | null>(null);
  sprint = $state.raw<SprintStatus | null>(null);
  loaded = $state(false);
  private ctl: AbortController | null = null;

  constructor(
    readonly vaultID: string,
    readonly boardPath: string,
    readonly projectPath: string,
    readonly kind: 'backlog' | 'sprint',
  ) {}

  get projectDir(): string {
    return this.projectPath.replace(/\/?project\.md$/, '');
  }

  async load(): Promise<void> {
    this.ctl?.abort();
    const ctl = (this.ctl = new AbortController());
    const boardID = notes.list.find((n) => n.path === this.boardPath)?.id;
    try {
      const [list, st, sp] = await Promise.all([
        listIssues(this.vaultID, this.projectPath, {}, ctl.signal),
        projectStatus(this.vaultID, this.projectPath, 3, ctl.signal).catch(() => null),
        this.kind === 'sprint' && boardID ? sprintStatus(this.vaultID, boardID, ctl.signal).catch(() => null) : Promise.resolve(null),
      ]);
      if (ctl.signal.aborted) return;
      this.issues = new Map(list.map((i) => [i.path, i]));
      this.status = st;
      this.sprint = sp;
    } catch {
      /* offline: cards keep their inline tokens */
    } finally {
      if (!ctl.signal.aborted) this.loaded = true;
    }
  }

  issueOf(cardText: string): Issue | null {
    return issueOfCard(cardText, this.boardPath, this.issues);
  }

  /** New issue + its card at `lane` / `index` (one changeset). */
  async add(lane: string, index: number, title: string): Promise<string | null> {
    const r = await createIssueAt(this.vaultID, { project: this.projectPath, title, board: this.boardPath, lane, index }, () => void this.load());
    if (!r.ok) return r.error;
    void this.load();
    return null;
  }

  /** The changeset of the last successful move (the board's `u`). */
  lastChangeset: string | null = null;

  /** Card move across lanes = issue.move (card + status, one changeset). */
  async move(card: Record<string, unknown>, toLane: string, toLaneIndex: number, toIndex: number): Promise<string | null> {
    this.lastChangeset = null;
    const r = await moveIssueCard(this.vaultID, { from: this.boardPath, card, toLane, toLaneIndex, toIndex }, () => void this.load());
    if (!r.ok) return r.error;
    this.lastChangeset = r.changeset ?? null;
    void this.load();
    return null;
  }

  /** Revert a move's changeset (the board's `u`). */
  async revert(changeset: string): Promise<boolean> {
    const { undoChangeset } = await import('../headless-undo.ts');
    const ok = await undoChangeset(this.vaultID, changeset, () => void this.load());
    if (ok) void this.load();
    return ok;
  }

  async promote(cards: Record<string, unknown>[]): Promise<string | null> {
    if (!cards.length) return t.lib.allCardsIssues;
    const r = await promoteCards(this.vaultID, this.boardPath, cards, () => void this.load());
    if (!r.ok) return r.error;
    void this.load();
    return null;
  }

  destroy(): void {
    this.ctl?.abort();
  }
}
