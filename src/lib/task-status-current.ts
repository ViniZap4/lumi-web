// The status registry of the book on screen (SPEC-PROJECTS §2.1), for
// code that renders or parses markers without a vault in hand: the
// markdown renderer, Live Preview, the board parser. Set by
// lib/task-statuses.svelte.ts. Dependency-free (runs in node tests).

import { DEFAULT_STATUS_SET, StatusSet, type TaskStatus } from './ops/status.ts';

let current: StatusSet = DEFAULT_STATUS_SET;
let currentJSON = '';
let gen = 0;
let key = '';

/** Sets the registry on screen (null/empty = the defaults). */
export function setRenderTaskStatuses(list: readonly TaskStatus[] | null | undefined): void {
  const json = list && list.length ? JSON.stringify(list) : '';
  if (json === currentJSON) return;
  currentJSON = json;
  key = json ? 's' + ++gen : '';
  current = json ? new StatusSet(list) : DEFAULT_STATUS_SET;
}

/** The registry on screen. */
export function renderTaskStatuses(): StatusSet {
  return current;
}

/** A short key that changes with the registry ('' for the defaults):
 *  part of the renderer's block cache keys. */
export function renderTaskStatusesKey(): string {
  return key;
}

/** ctx.task_statuses for planning beside the renderer (undefined = defaults). */
export function renderTaskStatusesCtx(): TaskStatus[] | undefined {
  return current === DEFAULT_STATUS_SET ? undefined : [...current.list];
}
