// @vitest-environment jsdom
//
// Owner report 2026-12-01 ("quando troca de página ele não troca de
// primeira"): the editor load is async (chunks + session). Moving to
// another note while it is in flight must neither swallow the new
// note's enter() nor let the old load resurrect edit mode later.

import { describe, it, expect, vi, afterEach } from 'vitest';

vi.mock('../../lib/editor-boot.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/editor-boot.ts')>();
  return { ...actual, acquireEditorSession: vi.fn() };
});

import { acquireEditorSession, editorPool } from '../../lib/editor-boot.ts';
import { vaults } from '../../lib/vaults.svelte.ts';
import { notes } from '../../lib/notes.svelte.ts';
import { Workspace } from './workspace.svelte.ts';
import type { EditorSession } from '../../lib/editor-session.svelte.ts';

type Deferred<T> = { promise: Promise<T>; resolve: (v: T) => void };
function deferred<T>(): Deferred<T> {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

const fakeSession = (noteID: string) =>
  ({ vaultID: 'v1', noteID, editable: true, isDestroyed: false, lineageConflict: false, ytext: { toString: () => '' } }) as unknown as EditorSession;

function selectNote(id: string): void {
  notes.selectedID = id;
  notes.content = { id, vault_id: 'v1', path: `${id}.md`, frontmatter: {}, body: `# ${id}` };
}

async function flush(): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve();
}

afterEach(() => {
  vi.mocked(acquireEditorSession).mockReset();
  vi.restoreAllMocks();
  notes.selectedID = null;
  notes.content = null;
  vaults.selectedID = null;
});

describe('EditingController.enter — note switches while the editor loads', () => {
  function setup() {
    const ws = new Workspace();
    // Skip the NoteEditor chunk import: only the session matters here.
    ws.edit.NoteEditor = (() => {}) as never;
    vaults.selectedID = 'v1';
    const release = vi.spyOn(editorPool, 'release').mockImplementation(() => {});
    return { ws, release };
  }

  it("a load for another note does not swallow the new note's enter", async () => {
    const { ws, release } = setup();
    const a = deferred<EditorSession | string>();
    vi.mocked(acquireEditorSession).mockImplementation((_v, id) => (id === 'a' ? a.promise : Promise.resolve(fakeSession(id))));

    selectNote('a');
    const first = ws.edit.enter();
    // The user moves on to b (open-in-editing, explorer Enter, a link)
    // before a's chunks / session arrived.
    selectNote('b');
    const second = ws.edit.enter();
    await second;
    expect(acquireEditorSession).toHaveBeenCalledWith('v1', 'b');
    expect(ws.edit.session?.noteID).toBe('b');
    expect(ws.edit.mode).toBe(true);

    // a lands late: released, never replaces b's session.
    a.resolve(fakeSession('a'));
    await first;
    await flush();
    expect(ws.edit.session?.noteID).toBe('b');
    expect(release).toHaveBeenCalledWith(expect.objectContaining({ noteID: 'a' }));
    expect(ws.edit.loading).toBe(false);
  });

  it('exit() abandons a load in flight: it never turns the editor on later', async () => {
    const { ws, release } = setup();
    const a = deferred<EditorSession | string>();
    vi.mocked(acquireEditorSession).mockImplementation(() => a.promise);

    selectNote('a');
    const p = ws.edit.enter();
    expect(ws.edit.loading).toBe(true);
    ws.edit.exit();
    expect(ws.edit.loading).toBe(false);
    a.resolve(fakeSession('a'));
    await p;
    expect(ws.edit.mode).toBe(false);
    expect(ws.edit.session).toBeNull();
    expect(release).toHaveBeenCalledWith(expect.objectContaining({ noteID: 'a' }));
  });

  it('a second enter() for the same note while loading is a no-op (one session)', async () => {
    const { ws } = setup();
    const a = deferred<EditorSession | string>();
    vi.mocked(acquireEditorSession).mockImplementation(() => a.promise);
    selectNote('a');
    const p1 = ws.edit.enter();
    const p2 = ws.edit.enter();
    a.resolve(fakeSession('a'));
    await Promise.all([p1, p2]);
    expect(acquireEditorSession).toHaveBeenCalledTimes(1);
    expect(ws.edit.session?.noteID).toBe('a');
  });
});
