// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { taskToggleCallAt, planTaskToggle, taskToggleEditsAt } from './tasks.ts';
import { taskMarkers, taskToggle } from '../markdown.ts';
import { applyTextEdits } from '../text-diff.ts';
import { ORIGIN_OP } from './origin.ts';

const NOTE = '# Compras\n\n- [ ] café\n- [x] pão\n\n> - [ ] citado\n\n```\n- [ ] código\n```\n- [ ] café\n';

describe('task.toggle from a box offset', () => {
  it('addresses the task by content and flips it with one character', () => {
    const box = taskMarkers(NOTE)[0];
    const call = taskToggleCallAt(NOTE, box)!;
    expect(call.op).toBe('task.toggle');
    expect(call.args.checked).toBe(true);
    expect(call.args.task).toEqual({ h: expect.stringMatching(/^[0-9a-f]{8}$/), n: 0 });
    expect(taskToggleEditsAt(NOTE, box)).toEqual([taskToggle(NOTE, 0)]);
  });

  it('a repeated line is told apart by its occurrence', () => {
    const boxes = taskMarkers(NOTE);
    const last = taskToggleCallAt(NOTE, boxes[boxes.length - 1])!;
    expect(last.args.task.n).toBe(1);
    expect(last.args.task.h).toBe(taskToggleCallAt(NOTE, boxes[0])!.args.task.h);
  });

  it('unchecks a checked task', () => {
    const call = taskToggleCallAt(NOTE, taskMarkers(NOTE)[1])!;
    expect(call.args.checked).toBe(false);
    expect(applyTextEdits(NOTE, taskToggleEditsAt(NOTE, taskMarkers(NOTE)[1])!)).toContain('- [ ] pão');
  });

  it('a quoted task is not a planner task: the caller keeps its own change', () => {
    const quoted = taskMarkers(NOTE)[2];
    expect(NOTE.slice(quoted - 1, quoted + 2)).toBe('[ ]');
    expect(taskToggleCallAt(NOTE, quoted)).toBeNull();
  });

  it('the address re-resolves after edits elsewhere; a gone task is stale', () => {
    const call = taskToggleCallAt(NOTE, taskMarkers(NOTE)[1])!;
    const moved = 'Intro nova\n\n' + NOTE;
    const p = planTaskToggle(moved, call);
    expect(p.ok && applyTextEdits(moved, p.edits)).toContain('- [ ] pão');
    const gone = planTaskToggle(NOTE.replace('- [x] pão\n', ''), call);
    expect(gone).toMatchObject({ ok: false, code: 'stale_address' });
  });

  it('applied as an op it is one lumi:op transaction and one undo step', () => {
    const doc = new Y.Doc();
    const yt = doc.getText('content');
    yt.insert(0, NOTE);
    const um = new Y.UndoManager(yt, { trackedOrigins: new Set([ORIGIN_OP]) });
    const edits = taskToggleEditsAt(yt.toString(), taskMarkers(NOTE)[0])!;
    doc.transact(() => {
      for (const e of [...edits].reverse()) {
        if (e.to > e.from) yt.delete(e.from, e.to - e.from);
        if (e.insert) yt.insert(e.from, e.insert);
      }
    }, ORIGIN_OP);
    expect(yt.toString()).toContain('- [x] café');
    um.undo();
    expect(yt.toString()).toBe(NOTE);
  });
});
