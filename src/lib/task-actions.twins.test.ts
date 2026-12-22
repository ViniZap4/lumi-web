// @vitest-environment jsdom
// `Space t r`: the rule goes to the task it was opened on. The text may
// change while the dialog is open, and two tasks may read the same.
import { describe, expect, it, vi } from 'vitest';

const answer = vi.hoisted(() => ({ during: () => {} }));
vi.mock('./recurrence/open.ts', () => ({
  openRecurrenceEditor: async () => {
    answer.during();
    return { recurrence: 'every day' };
  },
}));
vi.mock('./editor-boot.ts', () => ({
  applyAsOp: (s: { ytext: { text: string } }, edits: { from: number; to: number; insert: string }[]) => {
    s.ytext.text = edits.reduceRight((t, e) => t.slice(0, e.from) + e.insert + t.slice(e.to), s.ytext.text);
  },
  editorPool: { peek: () => live },
}));

import { drawnTasks } from './markdown.ts';
import { recurrenceInReader, recurrenceInSession } from './task-actions.ts';

const ctx = { kind: 'markdown' as const, today: '2026-01-05' };
let live: ReturnType<typeof session> | null = null;
const session = (text: string) => ({ editable: true, isDestroyed: false, ytext: { text, toString() { return this.text; } } });
const T = '- [ ] pagar 📅 2026-01-10';

describe('the recurrence editor', () => {
  it.each([
    ['nothing changed', `${T}\n${T}`, `${T}\n${T}`, 1],
    ['a line below changed', `${T}\n${T}\nfim`, `${T}\n${T}\noutro`, 1],
    ['a line came above the only one', T, `novo\n${T}`, 1],
  ])('%s: written on that task', async (_n, before, after, line) => {
    const s = session(before);
    answer.during = () => (s.ytext.text = after);
    const at = before.lastIndexOf('- [ ]');
    expect(typeof (await recurrenceInSession(s as never, at, ctx, null))).toBe('object');
    const [was, now] = [after.split('\n'), s.ytext.text.split('\n')];
    expect(now.flatMap((l, i) => (l === was[i] ? [] : [i]))).toEqual([line]);
  });

  it.each([
    ['its twin may stand where it was', `${T}\n${T}`, `outra\n${T}`],
    ['it was removed', `${T}\nfim`, 'fim'],
  ])('%s: nothing is written, and it says the task is gone', async (_n, before, after) => {
    const s = session(before);
    answer.during = () => (s.ytext.text = after);
    expect(await recurrenceInSession(s as never, before.lastIndexOf('- [ ]'), ctx, null)).toBe('gone');
    expect(s.ytext.text).toBe(after);

    live = session(after);
    answer.during = () => {};
    expect(await recurrenceInReader('v', 'n', drawnTasks(before).at(-1)!, before, ctx, null)).toEqual({ error: 'gone' });
    expect(live.ytext.text).toBe(after);
  });

  it('a line that changed since it was drawn is gone, not "no task here"', async () => {
    expect(await recurrenceInReader('v', 'n', drawnTasks(T)[0], T + ' mais', ctx, null)).toEqual({ error: 'gone' });
  });
});
