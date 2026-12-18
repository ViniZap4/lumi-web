// The status registry of the book on screen (SPEC-PROJECTS §2.1), for
// code that renders or parses markers without a vault in hand: the
// markdown renderer, Live Preview, the board parser. Set by
// lib/task-statuses.svelte.ts. Dependency-free (runs in node tests).
//
// A cross-book pane (SPEC-PARTE2 §3.1) renders with ITS book's registry:
// `withRenderTaskStatuses` swaps the registry for one synchronous render.

import { DEFAULT_STATUS_SET, StatusSet, type TaskStatus } from '@lumi/lfm/status';

interface Entry {
  set: StatusSet;
  /** Part of the renderer's block cache keys ('' for the defaults). */
  key: string;
}

const DEFAULTS: Entry = { set: DEFAULT_STATUS_SET, key: '' };
// One entry per distinct registry, so a key stays the same when a pane
// swaps a registry in and out (the block caches keep their hits).
const memo = new Map<string, Entry>();
const MEMO_MAX = 32;
let gen = 0;
let current: Entry = DEFAULTS;

function entryFor(list: readonly TaskStatus[] | null | undefined): Entry {
  const json = list && list.length ? JSON.stringify(list) : '';
  if (!json) return DEFAULTS;
  let e = memo.get(json);
  if (!e) {
    if (memo.size >= MEMO_MAX) memo.delete(memo.keys().next().value as string);
    e = { set: new StatusSet(list!), key: 's' + ++gen };
    memo.set(json, e);
  }
  return e;
}

/** Sets the registry on screen (null/empty = the defaults). */
export function setRenderTaskStatuses(list: readonly TaskStatus[] | null | undefined): void {
  current = entryFor(list);
}

/** Runs `fn` (synchronous) with `list` as the registry on screen — a
 *  cross-book pane's render — then restores the open book's. */
export function withRenderTaskStatuses<T>(list: readonly TaskStatus[] | null | undefined, fn: () => T): T {
  const prev = current;
  current = entryFor(list);
  try {
    return fn();
  } finally {
    current = prev;
  }
}

/** The registry on screen. */
export function renderTaskStatuses(): StatusSet {
  return current.set;
}

/** A short key that changes with the registry ('' for the defaults):
 *  part of the renderer's block cache keys. */
export function renderTaskStatusesKey(): string {
  return current.key;
}

/** ctx.task_statuses for planning beside the renderer (undefined = defaults). */
export function renderTaskStatusesCtx(): TaskStatus[] | undefined {
  return current.set === DEFAULT_STATUS_SET ? undefined : [...current.set.list];
}
