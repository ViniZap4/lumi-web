// Wire shapes of the projects v2 reads (SPEC-PROJECTS-V2 §7: `issue.list`,
// `project.list`, `roadmap.read`) and the view's own value types.

/** One issue row of `issue.list` (go/ops rowView). */
export interface Row {
  /** The executor's note id (the index key); absent on older rows. */
  id?: string;
  path: string;
  key: string;
  title: string;
  type: string;
  status: string;
  category: string;
  rank: string;
  /** Paths of the resolved projects (the overview never appears). */
  projects: string[];
  priority?: string;
  assignee?: string;
  start?: string;
  due?: string;
  /** Resolved paths. */
  parent?: string;
  cycle?: string;
  release?: string;
  /** The cycles a cycle close carried the issue out of (resolved paths; registry 1.13.0). */
  carried?: string[];
  est?: number;
  labels?: string[];
  closed_at?: string;
  /** The day the issue was created (`created_at`'s date), for the flow chart. */
  created?: string;
  broken?: boolean;
  stale?: boolean;
  broken_parent?: boolean;
  duplicate_key?: boolean;
  incomplete?: boolean;
  /** A frontmatter reference is still a `[[wikilink]]` (Option A offers to convert). */
  legacyRefs?: true;
}

export interface ProjectNote {
  path: string;
  title: string;
  status: string;
  owner?: string;
  color?: string;
  filter?: string;
  overview?: boolean;
  issues?: { total: number; open: number };
}

export interface CycleNote {
  path: string;
  title: string;
  start?: string;
  end?: string;
  status: string;
  goal?: string;
  capacity?: number;
}

export interface ReleaseNote {
  path: string;
  title: string;
  due?: string;
  status: string;
}

/** The six project views in bar order: `1`–`6` (SPEC-NAVEGACAO-PROJETOS §2). */
export type ViewId = 'board' | 'list' | 'tree' | 'cycle' | 'roadmap' | 'reports';
export const VIEW_IDS: readonly ViewId[] = ['board', 'list', 'tree', 'cycle', 'roadmap', 'reports'];
/** Lista's groupings, in the `s g` picker's order (SPEC-NAVEGACAO-PROJETOS §7):
 *  categoria · nenhum · projeto · tipo · ciclo · pai. */
export type GroupBy = 'status' | 'none' | 'project' | 'type' | 'cycle' | 'parent';
export const GROUPS: readonly GroupBy[] = ['status', 'none', 'project', 'type', 'cycle', 'parent'];
export type Lens = 'backlog' | 'cycle' | 'mine' | 'open' | 'none' | 'all';

/** The filter text each quick lens (`s b` …) sets (SPEC-PROJECTS-V2 §6.1). */
export const LENS_QUERY: Record<Lens, string> = {
  backlog: 'status:backlog',
  cycle: 'cycle:current',
  mine: 'assignee:me',
  open: 'status:open',
  none: 'project:none status:all',
  all: 'status:all',
};
