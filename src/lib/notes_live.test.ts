// @vitest-environment jsdom
//
// The selected note's body follows the live feed: a /changes page that
// moves the note's updated_at refreshes `notes.content` (the primary
// reader), from a live session this tab holds when there is one, else
// from /content. It used to keep the first-loaded body until reopened.

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('./api.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./api.ts')>();
  return { ...actual, listNotes: vi.fn(), getNoteContent: vi.fn() };
});

import * as api from './api.ts';
import { notes } from './notes.svelte.ts';
import { loadNote, forgetNotes } from './note-content.ts';
import type { NoteContent, NoteSummary } from './types.ts';

const n = (id: string, at: string): NoteSummary => ({ id, vault_id: 'v', path: `${id}.md`, title: id, created_at: '', updated_at: at });
const c = (id: string, body: string): NoteContent => ({ id, vault_id: 'v', path: `${id}.md`, frontmatter: {}, body });
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(async () => {
  vi.mocked(api.listNotes).mockReset();
  vi.mocked(api.getNoteContent).mockReset();
  notes.offlineHooks = null;
  notes.liveBody = null;
  forgetNotes();
  await notes.openVault(null);
  vi.mocked(api.listNotes).mockResolvedValue({ notes: [n('a', 't1'), n('b', 't1')], limit: 200, offset: 0 } as any);
  await notes.openVault('v');
  vi.mocked(api.getNoteContent).mockResolvedValueOnce(c('a', 'one'));
  await notes.select('a');
});

describe('selected note follows the feed', () => {
  it('a change to the selected note refetches its body', async () => {
    vi.mocked(api.getNoteContent).mockResolvedValueOnce(c('a', 'one two'));
    notes.applyChanges('v', [n('a', 't2')], []);
    await flush();
    expect(notes.content?.body).toBe('one two');
    expect(api.getNoteContent).toHaveBeenCalledTimes(2);
  });

  it('a change to another note does not refetch', async () => {
    notes.applyChanges('v', [n('b', 't2')], []);
    await flush();
    expect(api.getNoteContent).toHaveBeenCalledTimes(1);
    expect(notes.content?.body).toBe('one');
  });

  it('re-applying the same page is a no-op', async () => {
    vi.mocked(api.getNoteContent).mockResolvedValueOnce(c('a', 'one two'));
    notes.applyChanges('v', [n('a', 't2')], []);
    await flush();
    notes.applyChanges('v', [n('a', 't2')], []);
    await flush();
    expect(api.getNoteContent).toHaveBeenCalledTimes(2);
  });

  it('a live session in this tab is read without a round trip', async () => {
    notes.liveBody = (v, id) => (v === 'v' && id === 'a' ? 'live text' : null);
    notes.applyChanges('v', [n('a', 't2')], []);
    await flush();
    expect(notes.content?.body).toBe('live text');
    expect(api.getNoteContent).toHaveBeenCalledTimes(1);
  });

  it('a change announced while the first load is in flight is fetched after it', async () => {
    await notes.select(null);
    let release!: (v: NoteContent) => void;
    vi.mocked(api.getNoteContent)
      .mockImplementationOnce(() => new Promise((r) => (release = r)))
      .mockResolvedValueOnce(c('b', 'new'));
    const p = notes.select('b');
    notes.applyChanges('v', [n('b', 't2')], []);
    release(c('b', 'old'));
    await p;
    await flush();
    expect(notes.content?.body).toBe('new');
  });

  it('loadNote does not hand out the reader body once the feed moved past it', async () => {
    // Refetch fails: the reader keeps the old body, other surfaces must
    // not reuse it as current.
    vi.mocked(api.getNoteContent).mockRejectedValueOnce(new Error('boom'));
    notes.applyChanges('v', [n('a', 't2')], []);
    await flush();
    vi.mocked(api.getNoteContent).mockResolvedValueOnce(c('a', 'fresh'));
    const r = await loadNote('v', 'a');
    expect(r.content.body).toBe('fresh');
  });
});
