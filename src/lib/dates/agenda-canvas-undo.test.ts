// @vitest-environment jsdom
//
// A date set from the agenda on a canvas that is open here, and taken back
// after somebody else's edit (B-100): the file keeps its layout and its JSON.
import { expect, it, vi } from 'vitest';
import * as Y from 'yjs';

vi.mock('../books.svelte.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../books.svelte.ts')>();
  real.books.isReadOnly = () => false;
  return real;
});

import { editorPool } from '../editor-boot.ts';
import type { EditorSession } from '../editor-session.svelte.ts';
import { runItemOp } from './agenda.svelte.ts';

const card = (id: string, text: string, x: number): object => ({ id, type: 'text', text, x, y: 0, width: 200, height: 80 });
const SRC = JSON.stringify({ nodes: [card('a', 'Entrega 📅 2026-12-30', 0), card('b', 'b', 300)], edges: [] });
function live(src: string) {
  const ydoc = new Y.Doc();
  const ytext = ydoc.getText('content');
  ytext.insert(0, src);
  const undoManager = new Y.UndoManager(ytext, { trackedOrigins: new Set() });
  vi.spyOn(editorPool, 'peek').mockReturnValue({ ydoc, ytext, undoManager, editable: true, isDestroyed: false } as unknown as EditorSession);
  return {
    ytext,
    undoManager,
    other: (from: string, to: string) => {
      const at = ytext.toString().indexOf(from);
      ydoc.transact(() => { ytext.delete(at, from.length); ytext.insert(at, to); }, 'ws');
    },
  };
}
async function setDate(): Promise<() => Promise<unknown>> {
  const item = { kind: 'canvas', note_id: 'n', addr: { node: 'a' } } as unknown as Parameters<typeof runItemOp>[1];
  const r = await runItemOp('v', item, 'date.set', { target: { node: 'a' }, field: 'due', value: '2026-12-31' }, '');
  expect(r.ok).toBe(true);
  return (r as { undo: () => Promise<unknown> }).undo;
}

it('a date set on a canvas on one line writes the date only, and its undo leaves the other edit whole', async () => {
  const c = live(SRC);
  const undo = await setDate();
  expect(c.ytext.toString()).toBe(SRC.replace('2026-12-30', '2026-12-31'));
  c.other('"x":300', '"x":340');
  expect(await undo()).toBe(true);
  expect(c.ytext.toString()).toBe(SRC.replace('"x":300', '"x":340'));
});

it('the same with a comma missing between two cards: the comma and the date are written, not the file', async () => {
  const c = live(SRC.replace('},{', '}{'));
  const undo = await setDate();
  expect(c.ytext.toString()).toBe(SRC.replace('2026-12-30', '2026-12-31'));
  c.other('"x":300', '"x":340');
  expect(await undo()).toBe(true);
  expect(c.ytext.toString()).toBe(SRC.replace('},{', '}{').replace('"x":300', '"x":340'));
});

it('an undo that would leave the canvas invalid is not taken', async () => {
  // A key twice: this file cannot be kept, it is written whole.
  const c = live(SRC.replace('"x":0', '"x":1,"x":0'));
  const undo = await setDate();
  c.other('"x":300', '"x":340');
  const was = c.ytext.toString();
  expect(await undo()).toBe(false);
  expect(c.ytext.toString()).toBe(was);
  expect(c.undoManager.undoStack).toHaveLength(0);
});
