// Projects v2 over the operations executor (SPEC-PROJECTS-V2 §7): the reads
// (`issue.list` paged, `project.list`, `roadmap.read`) and the writes. Every
// write is one request = one changeset = one "Desfazer". Lazy chunk only.

import { isNetworkError, ops } from '../api.ts';
import { ApiError } from '../types.ts';
import { neverRan, refused, refusedCode } from '../refusal.ts';
import type { OpCallWire, OpResultWire } from '../ops-wire.ts';
import { editorSettings } from '../editor-settings.svelte.ts';
import { serverText } from '../dates/server-text.ts';
import t from '../i18n/catalog/projects2.ts';
import type { IndexRowWire } from './issue-index.ts';
import type { CycleNote, ProjectNote, ReleaseNote, Row } from './types.ts';
import type { Report, Summary } from '../ops/projects2-cycles.ts';

/** A failed read or write, with a message fit for a toast. */
export class P2Error extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly offline = false,
    /** The server read it and will not take it (lib/refusal.ts). */
    readonly refused = false,
    /** The answer itself. */
    cause?: unknown,
  ) {
    super(message, { cause });
  }
}

function fail(e: unknown): never {
  if (e instanceof P2Error) throw e;
  if (isNetworkError(e)) throw new P2Error('offline', t.err.offline, true, false, e);
  if (e instanceof ApiError) throw new P2Error(e.code ?? 'error', describe(e.code, e.body?.message_pt ?? e.message), false, refused(e), e);
  throw new P2Error('error', t.err.failed, false, false, e);
}

/** The model-2 gate answers `unsupported_model` / `unknown_op` from an older server. */
function describe(code: string | undefined, messagePt: string | undefined): string {
  if (code === 'unsupported_model' || code === 'unknown_op') return t.err.needsServer;
  return serverText(messagePt, t.err.failed);
}

function unwrap<T>(r: OpResultWire | undefined): T {
  if (!r) throw new P2Error('empty', t.err.failed);
  if (!r.ok) throw new P2Error(r.error?.code ?? 'error', describe(r.error?.code, r.error?.message_pt));
  return r.result as T;
}

async function one<T>(vaultID: string, call: OpCallWire, signal?: AbortSignal): Promise<T> {
  try {
    const res = await ops(vaultID, [call], { signal });
    return unwrap<T>(res.results[0]);
  } catch (e) {
    return fail(e);
  }
}

const PAGE = 1000;

/** Every row of a project's view (`status:all`), following the cursor. */
export async function readRows(vaultID: string, project: string, signal?: AbortSignal): Promise<Row[]> {
  const out: Row[] = [];
  let cursor = '';
  for (let i = 0; i < 20; i++) {
    const r = await one<{ rows: Row[]; total: number; next?: string }>(vaultID, { op: 'issue.list', args: { project, query: 'status:all', limit: PAGE, ...(cursor ? { cursor } : {}) } }, signal);
    out.push(...(r?.rows ?? []));
    if (!r?.next) break;
    cursor = r.next;
  }
  return out;
}

export async function readProjects(vaultID: string, signal?: AbortSignal): Promise<ProjectNote[]> {
  const r = await one<{ projects: ProjectNote[] }>(vaultID, { op: 'project.list', args: {} }, signal);
  return r?.projects ?? [];
}

export interface RoadmapLists {
  today: string;
  cycles: CycleNote[];
  releases: ReleaseNote[];
}

/** Cycles and releases (the pickers and `cycle:current`): `roadmap.read`. */
export async function readRoadmap(vaultID: string, project: string, signal?: AbortSignal): Promise<RoadmapLists> {
  const r = await one<{ today?: string; cycles?: CycleNote[]; releases?: ReleaseNote[] }>(vaultID, { op: 'roadmap.read', args: { project } }, signal);
  return { today: r?.today ?? '', cycles: r?.cycles ?? [], releases: r?.releases ?? [] };
}

// ---- cycle points (registry 1.13.0, SPEC-NAVEGACAO-PROJETOS §6.1.1) --------------

/** Every visible cycle with the project's points: `cycle.summary`, following `next`
 *  (one page in every real book). A cursor that no longer decodes restarts once. */
export async function readCycleSummary(vaultID: string, project: string, signal?: AbortSignal): Promise<Summary> {
  let out: Summary | null = null;
  let after = '';
  for (let i = 0; i < 20; i++) {
    let r: Summary;
    try {
      r = await one<Summary>(vaultID, { op: 'cycle.summary', args: { project, ...(after ? { after } : {}) } }, signal);
    } catch (e) {
      if (after && (e as P2Error).code === 'invalid_args') {
        out = null;
        after = '';
        continue;
      }
      throw e;
    }
    out = out ? { ...r, cycles: [...out.cycles, ...r.cycles] } : r;
    if (!r.more || !r.next) break;
    after = r.next;
  }
  return out!;
}

/** The viewed cycle in detail: `cycle.report`. */
export function readCycleReport(vaultID: string, cycle: string, project: string, signal?: AbortSignal): Promise<Report> {
  return one<Report>(vaultID, { op: 'cycle.report', args: { cycle, project } }, signal);
}

/** Relatórios' counts: `project.status` (model 2 shape). */
export interface ProjectStatus2 {
  issues?: { total?: number; open?: number; backlog?: number; active?: number; done?: number };
  by_type?: Record<string, number>;
  health?: string;
}

export function readProjectStatus(vaultID: string, project: string, signal?: AbortSignal): Promise<ProjectStatus2> {
  return one<ProjectStatus2>(vaultID, { op: 'project.status', args: { project } }, signal);
}

/** `code` of a write whose answer was lost: it may have run. */
export const UNANSWERED = 'unanswered';

export interface WriteOk {
  results: OpResultWire[];
  changeset?: string;
}

/** Runs ops as one request. `key` is the idempotency key (reused by retries:
 *  the server compares the whole request, `link` included). */
export async function write(vaultID: string, calls: OpCallWire[], key?: string, dryRun = false, o: { link?: 'markdown' | 'wiki'; signal?: AbortSignal } = {}): Promise<WriteOk> {
  try {
    const res = await ops(vaultID, calls, { linkStyle: o.link ?? editorSettings.value.linkFormat, key, dryRun, signal: o.signal });
    const bad = res.results.find((x) => !x?.ok);
    if (bad) {
      const no = refusedCode(bad.error?.code);
      throw new P2Error(bad.error?.code ?? 'error', describe(bad.error?.code, bad.error?.message_pt), false, no, Object.assign(new ApiError(no ? 422 : 503, { error: bad.error?.code ?? 'internal' }), { replay: res.replay }));
    }
    // One answer for each op, or it is not lumi's (a proxy's page is a 200 too).
    if (res.results.length !== calls.length) throw new P2Error('empty', t.err.failed);
    return { results: res.results, changeset: res.changeset_id };
  } catch (e) {
    // With a key the caller sends it again, and needs the reason of a refusal.
    if (!dryRun && !(e instanceof P2Error) && !neverRan(e) && !(key && refused(e))) throw new P2Error(UNANSWERED, t.err.unconfirmed, isNetworkError(e), false, e);
    return fail(e);
  }
}

// ---- the issue index (SPEC-PROJECTS-V2 §3.5) ----------------------------------

/** One `issue.list {since}` page: the changed rows, the ids to forget and the new head. */
export interface SincePage {
  rows: IndexRowWire[];
  index_schema?: number | string;
  removed: string[];
  head: number | string;
  more?: boolean;
}

export function readSince(vaultID: string, since: number | string, signal?: AbortSignal): Promise<SincePage> {
  return one<SincePage>(vaultID, { op: 'issue.list', args: { project: 'all', since, limit: 1000 } }, signal);
}

/** Every issue of the book (`project: all`), the full-list fallback. */
export const readAllRows = (vaultID: string, signal?: AbortSignal): Promise<Row[]> => readRows(vaultID, 'all', signal);
