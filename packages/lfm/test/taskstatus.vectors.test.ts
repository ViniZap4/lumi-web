// The taskstatus family (spec/vectors/taskstatus/cases.json, SPEC-PROJECTS
// §2, LFM 1.3) against the registry and its validator. The `parse` cases
// need a markdown line scanner, which is the client's own: the web runs
// them in src/lib/ops/taskstatus.vectors.test.ts.
import { describe, expect, it } from 'vitest';
import { DEFAULT_TASK_STATUSES, StatusSet, TASK_MODIFIERS, statusDone, statusIsTask, type TaskStatus } from '../src/status.ts';
import { validateTaskStatuses } from '../src/status-validate.ts';
import { readVector } from './vectors.ts';

interface Cases {
  defaults: TaskStatus[];
  modifiers: unknown[];
  cycle: { symbol: string; next: string }[];
  toggle: { symbol: string; to: string | null }[];
  validate: { name: string; statuses: TaskStatus[]; ok: boolean }[];
}

const v = readVector<Cases>('taskstatus/cases.json');

describe.skipIf(!v)('spec/vectors/taskstatus', () => {
  const set = new StatusSet(null);

  it('defaults and modifiers', () => {
    expect(v!.defaults).toEqual(DEFAULT_TASK_STATUSES);
    expect(v!.modifiers).toEqual(TASK_MODIFIERS);
  });

  for (const x of v?.cycle ?? []) {
    it(`cycle/${JSON.stringify(x.symbol)}`, () => expect(set.of(x.symbol).next).toBe(x.next));
  }

  for (const x of v?.toggle ?? []) {
    it(`toggle/${JSON.stringify(x.symbol)}`, () => {
      const st = set.of(x.symbol);
      const got = statusIsTask(st) ? (statusDone(st) ? set.todoSymbol() : set.doneSymbol()) : null;
      expect(got).toBe(x.to);
    });
  }

  for (const x of v?.validate ?? []) {
    it(`validate/${x.name}`, () => expect(validateTaskStatuses(x.statuses) === '').toBe(x.ok));
  }
});
