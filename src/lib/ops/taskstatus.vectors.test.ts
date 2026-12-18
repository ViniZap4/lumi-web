// The taskstatus family (lumi-spec vectors/taskstatus/cases.json,
// SPEC-PROJECTS §2) against the registry, the markdown scanner and the
// card parser; mirrors go/ops/taskstatus_vectors_test.go. Skips when the
// spec checkout is absent (CI without spec/).

import { describe, expect, it } from 'vitest';
import { DEFAULT_TASK_STATUSES, StatusSet, TASK_MODIFIERS, statusDone, statusIsTask, type TaskStatus } from '@lumi/lfm/status';
import { validateTaskStatuses } from '@lumi/lfm/status-validate';
import { scanMarkdown } from './markdown-ops.ts';
import { itemMatch } from './kanban.ts';

interface Cases {
  defaults: TaskStatus[];
  modifiers: unknown[];
  parse: { name: string; line: string; task: boolean; symbol?: string; modifier?: string; type?: string; done?: boolean; text?: string }[];
  cycle: { symbol: string; next: string }[];
  toggle: { symbol: string; to: string | null }[];
  validate: { name: string; statuses: TaskStatus[]; ok: boolean }[];
}

const fromSubmodule = import.meta.glob('/spec/vectors/taskstatus/cases.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const fromUmbrella = import.meta.glob('../../../../spec/vectors/taskstatus/cases.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const v = (Object.values(fromSubmodule)[0] ?? Object.values(fromUmbrella)[0]) as Cases | undefined;

describe.skipIf(!v)('taskstatus vectors (lumi-spec vectors/taskstatus)', () => {
  // The describe body still runs when skipped (CI checks out web-client
  // alone, without spec/): no vectors, empty lists.
  const c: Cases = v ?? { defaults: [], modifiers: [], parse: [], cycle: [], toggle: [], validate: [] };
  const set = new StatusSet(null);

  it('defaults and modifiers', () => {
    expect(c.defaults).toEqual(DEFAULT_TASK_STATUSES);
    expect(c.modifiers).toEqual(TASK_MODIFIERS);
  });

  for (const p of c.parse) {
    it(`parse/${p.name}`, () => {
      const l = scanMarkdown(p.line)[0];
      expect(l.task, 'task').toBe(p.task);
      if ('-*+'.includes(p.line[0])) expect((itemMatch(p.line)?.box ?? -1) >= 0, 'card checkbox').toBe(p.task);
      if (!p.task) return;
      const st = set.of(l.status);
      expect([l.status, l.mod, st.type, statusDone(st), p.line.slice(l.contentStart, l.cEnd)]).toEqual([p.symbol ?? '', p.modifier ?? '', p.type, p.done ?? false, p.text ?? '']);
    });
  }

  it('cycle', () => {
    for (const x of c.cycle) expect(set.of(x.symbol).next, x.symbol).toBe(x.next);
  });

  it('toggle', () => {
    for (const x of c.toggle) {
      const st = set.of(x.symbol);
      const got = statusIsTask(st) ? (statusDone(st) ? set.todoSymbol() : set.doneSymbol()) : null;
      expect(got, x.symbol).toBe(x.to);
    }
  });

  for (const x of c.validate) {
    it(`validate/${x.name}`, () => {
      expect(validateTaskStatuses(x.statuses) === '').toBe(x.ok);
    });
  }
});
