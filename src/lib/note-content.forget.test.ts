// A note whose access was lost is read from the server again, never from
// the bodies kept for panes and hover cards.

import { it, expect, vi } from 'vitest';

vi.mock('./api.ts', async (orig) => ({ ...(await orig<object>()), getNoteContent: vi.fn() }));

import * as api from './api.ts';
import { forgetNote, loadNote, peekNote } from './note-content.ts';

it('forgetNote drops that note only', async () => {
  vi.mocked(api.getNoteContent).mockImplementation(async (_v, id) => ({ id, vault_id: 'v1', path: `${id}.md`, frontmatter: {}, body: id }));
  await loadNote('v1', 'a');
  await loadNote('v1', 'ab');
  forgetNote('v1', 'a');
  expect(peekNote('v1', 'a')).toBeNull();
  expect(peekNote('v1', 'ab')?.content.body).toBe('ab');
  await loadNote('v1', 'a');
  expect(api.getNoteContent).toHaveBeenCalledTimes(3);
});
