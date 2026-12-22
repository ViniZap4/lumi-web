// @vitest-environment jsdom
// The reader's task click is `task.setStatus` (SPEC-PROJECTS §2.3, SPEC-OPS §11): through the
// operations executor when no live session holds the note (one ULID
// per toggle, content address, explicit `checked`), through a pane's
// live session as one `lumi:op` transaction otherwise.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as Y from 'yjs';

const opsMock = vi.fn();
vi.mock('./api.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('./api.ts')>();
  return { ...real, ops: (...a: unknown[]) => opsMock(...a) };
});
vi.mock('./books.svelte.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('./books.svelte.ts')>();
  real.books.isReadOnly = () => false;
  return real;
});

import { toggleTaskHeadless, editorPool } from './editor-boot.ts';
import { drawnTasks } from './markdown.ts';
import { ORIGIN_OP } from './ops/origin.ts';
import { ApiError } from './types.ts';
import type { EditorSession } from './editor-session.svelte.ts';

const BODY = '# Compras\n\n- [ ] café\n- [x] pão\n';

beforeEach(() => {
  opsMock.mockReset();
});

describe('toggleTaskHeadless', () => {
  it('without a live session, calls the executor and returns the changeset', async () => {
    opsMock.mockResolvedValueOnce({ changeset_id: 'cs_1', results: [{ ok: true, op: 'task.setStatus', result: { checked: true } }], partial: false });
    const r = await toggleTaskHeadless('v1', 'compras', drawnTasks(BODY)[0], BODY);
    expect(opsMock).toHaveBeenCalledTimes(1);
    const [vault, calls] = opsMock.mock.calls[0];
    expect(vault).toBe('v1');
    // A click is task.setStatus with the explicit next symbol (idempotent on retry);
    // the default cycle is [ ] → [/] → [x] (SPEC-QUADRO-VIVO §9.1, D8).
    expect(calls).toEqual([{ op: 'task.setStatus', note: 'compras', args: { task: { h: expect.stringMatching(/^[0-9a-f]{8}$/), n: 0 }, symbol: '/' } }]);
    expect(r).toEqual({ text: '# Compras\n\n- [/] café\n- [x] pão\n', changesetID: 'cs_1' });
  });

  it('a stale task comes back as the executor\'s pt-BR message', async () => {
    opsMock.mockRejectedValueOnce(new ApiError(409, { error: 'stale_address', message_pt: 'O alvo mudou desde a última leitura. Leia de novo.' }));
    const r = await toggleTaskHeadless('v1', 'compras', drawnTasks(BODY)[1], BODY);
    expect(r).toEqual({ error: 'O alvo mudou desde a última leitura. Leia de novo.' });
  });

  it('with a live session, applies the planned edit as one lumi:op transaction (undoable)', async () => {
    const ydoc = new Y.Doc();
    const ytext = ydoc.getText('content');
    ytext.insert(0, 'Intro\n\n' + BODY);
    const undoManager = new Y.UndoManager(ytext, { trackedOrigins: new Set() });
    const s = { ydoc, ytext, undoManager, editable: true, isDestroyed: false } as unknown as EditorSession;
    const peek = vi.spyOn(editorPool, 'peek').mockReturnValue(s);
    const origins: unknown[] = [];
    ydoc.on('afterTransaction', (tr: Y.Transaction) => origins.push(tr.origin));
    // The reader's body is behind the CRDT text: the address still resolves.
    const r = await toggleTaskHeadless('v1', 'compras', drawnTasks(BODY)[0], BODY);
    expect(opsMock).not.toHaveBeenCalled();
    expect(origins).toEqual([ORIGIN_OP]);
    expect(r).toEqual({ text: 'Intro\n\n# Compras\n\n- [/] café\n- [x] pão\n' });
    undoManager.undo();
    expect(ytext.toString()).toBe('Intro\n\n' + BODY);
    peek.mockRestore();
  });

  it('the line changed in the live session: nothing is written, and it says so', async () => {
    const ydoc = new Y.Doc();
    const ytext = ydoc.getText('content');
    ytext.insert(0, '<!--\n- [ ] café\n-->\n- [ ] café com leite\n');
    const s = { ydoc, ytext, editable: true, isDestroyed: false } as unknown as EditorSession;
    const peek = vi.spyOn(editorPool, 'peek').mockReturnValue(s);
    const before = ytext.toString();
    const r = await toggleTaskHeadless('v1', 'compras', drawnTasks(BODY)[0], BODY);
    expect(r).toEqual({ error: 'Tarefa não encontrada (a nota mudou?).' });
    expect(ytext.toString()).toBe(before);
    expect(opsMock).not.toHaveBeenCalled();
    peek.mockRestore();
  });
});
