// @vitest-environment jsdom
//
// The outline rail is a chunk of its own; the idle warm-up brings it in,
// so opening a note doesn't wait for it.

import { expect, it, vi } from 'vitest';
import { preloadBookChunks, TocRail } from './chunks.ts';

it('the idle warm-up loads the outline rail', async () => {
  expect(TocRail.ready).toBe(false);
  preloadBookChunks();
  await vi.waitFor(() => expect(TocRail.ready).toBe(true), { timeout: 20_000 });
}, 30_000);
