// @vitest-environment jsdom
//
// A secondary pane switched to another note while its editor was still
// loading (owner report 2026-12-01, "o split é meio bugado, principalmente
// quando entra no modo de edição"): the pane must not stay stuck in a
// half-entered edit, and the old note's late session is released.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';

vi.mock('../lib/editor-boot.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/editor-boot.ts')>();
  return { ...actual, acquireEditorSession: vi.fn() };
});
vi.mock('../lib/note-content.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/note-content.ts')>();
  return {
    ...actual,
    peekNote: vi.fn(() => null),
    forgetNote: vi.fn(),
    loadNote: vi.fn(async (vid: string, id: string) => ({
      content: { id, vault_id: vid, path: `${id}.md`, frontmatter: {}, body: `# ${id}\n\nbody of ${id}\n` },
      stale: false,
    })),
  };
});
vi.mock('./NoteEditor.svelte', () => ({ default: () => ({ focus() {} }) }));

import NotePane from './NotePane.svelte';
import { notes } from '../lib/notes.svelte.ts';
import { forgetNote, loadNote } from '../lib/note-content.ts';
import { acquireEditorSession, editorPool } from '../lib/editor-boot.ts';
import type { EditorSession } from '../lib/editor-session.svelte.ts';
import type { PaneLeaf } from '../lib/pane-tree.ts';
// MarkdownView loads the link-kind decorator lazily; warm it so the import
// never lands after the environment is torn down.
import '../lib/link-kind.ts';

let target: HTMLElement | null = null;
let cmp: Record<string, any> | null = null;
afterEach(() => {
  if (cmp) unmount(cmp);
  cmp = null;
  target?.remove();
  target = null;
  vi.mocked(acquireEditorSession).mockReset();
  vi.restoreAllMocks();
});

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await Promise.resolve();
    await tick();
  }
  flushSync();
}

const noop = () => {};

describe('NotePane: note switch while the editor loads', () => {
  it('leaves the half-entered edit, releases the late session, and can edit the new note', async () => {
    let resolveA!: (s: EditorSession) => void;
    vi.mocked(acquireEditorSession).mockImplementation((_v, id) =>
      id === 'a' ? new Promise((r) => (resolveA = r as never)) : new Promise(() => {}),
    );
    const release = vi.spyOn(editorPool, 'release').mockImplementation(() => {});
    const states: { editing: boolean; title: string }[] = [];
    const props = $state({
      leaf: { kind: 'leaf', id: 'L2', note: 'a', view: null } as PaneLeaf,
      vaultID: 'v1',
      active: true,
      onfocus: noop, onclose: noop, onfollow: noop, onlink: noop, onhover: noop, onexplore: noop,
      onwin: noop, onpane: () => false, onpanepending: noop, onvimstate: noop,
      onstate: (s: { editing: boolean; title: string }) => states.push(s),
      onview: noop,
    });
    target = document.createElement('div');
    document.body.appendChild(target);
    cmp = mount(NotePane, { target, props });
    await settle();

    const first = cmp.enterEdit() as Promise<void>;
    expect(cmp.isEditing()).toBe(true);
    // The explorer / a link puts note b in this pane before a's editor came.
    props.leaf = { kind: 'leaf', id: 'L2', note: 'b', view: null } as PaneLeaf;
    await settle();
    expect(cmp.isEditing()).toBe(false);

    resolveA({ vaultID: 'v1', noteID: 'a' } as EditorSession);
    await first;
    expect(release).toHaveBeenCalledWith(expect.objectContaining({ noteID: 'a' }));

    // Editing b works on the first try (it used to return early forever).
    void cmp.enterEdit();
    await settle();
    expect(acquireEditorSession).toHaveBeenLastCalledWith('v1', 'b');
  });
});

const forget = vi.mocked(forgetNote);

describe('NotePane: the note is hidden and shown again', () => {
  it('"sem acesso" stays while the note is out of the list, then the pane reads it again by itself', async () => {
    const row = { id: 'a', vault_id: 'v1', path: 'a.md', title: 'A', created_at: '', updated_at: '2026-01-01T00:00:00Z' };
    const session = $state({ vaultID: 'v1', noteID: 'a', scope: null, editable: true, frozen: false, accessLost: false, stopped: false, lastError: 'sem acesso', isDestroyed: false });
    vi.mocked(acquireEditorSession).mockResolvedValue(session as unknown as EditorSession);
    vi.spyOn(editorPool, 'release').mockImplementation(() => {});
    notes.vaultID = 'v1';
    notes.list = [row];
    target = document.createElement('div');
    document.body.appendChild(target);
    cmp = mount(NotePane, { target, props: {
      leaf: { kind: 'leaf', id: 'L2', note: 'a', view: null } as PaneLeaf,
      vaultID: 'v1', active: true,
      onfocus: noop, onclose: noop, onfollow: noop, onlink: noop, onhover: noop, onexplore: noop,
      onwin: noop, onpane: () => false, onpanepending: noop, onvimstate: noop, onstate: noop, onview: noop,
    } });
    await settle();
    await cmp.enterEdit();
    await settle();
    expect(cmp.isEditing()).toBe(true);

    session.editable = false;
    session.accessLost = true;
    await settle();
    // The row is still in the list when the socket closes: not "back".
    expect(cmp.isEditing()).toBe(true);
    expect(target.textContent).toContain('sem acesso');
    expect(forget).toHaveBeenCalledWith('v1', 'a');
    // What the pane had must not come back: only what the server says now.
    let answer!: () => void;
    vi.mocked(loadNote).mockImplementation((vid, id) => new Promise((r) => (answer = () => r({ content: { id, vault_id: vid, path: 'a.md', frontmatter: {}, body: 'read again' }, stale: false }))));
    notes.list = [];
    await settle();
    expect(cmp.isEditing()).toBe(true);
    expect(target.textContent).not.toContain('body of a');

    const elsewhere = document.createElement('button');
    document.body.appendChild(elsewhere);
    elsewhere.focus();
    notes.list = [{ ...row }];
    await settle();
    expect(document.activeElement).toBe(elsewhere); // focus is not taken
    elsewhere.remove();
    expect(cmp.isEditing()).toBe(false);
    expect(target.textContent).not.toContain('sem acesso');
    expect(target.textContent).not.toContain('body of a');
    answer();
    await settle();
    expect(target.textContent).toContain('read again');
    notes.list = [];
    notes.vaultID = null;
  });
});
