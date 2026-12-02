import { describe, it, expect, vi } from 'vitest';
import * as Y from 'yjs';
import { ReaderLive, type ReaderSession } from './reader-live.svelte.ts';

function fakeSession(initial = '') {
  const doc = new Y.Doc();
  const ytext = doc.getText('content');
  let resolve!: () => void;
  const synced = new Promise<void>((r) => (resolve = r));
  const s = {
    ytext,
    synced: false,
    whenSynced: () => synced,
    destroy: vi.fn(),
    sync(text = initial) {
      if (text) ytext.insert(0, text);
      s.synced = true;
      resolve();
    },
  };
  return s;
}
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('live Reading view', () => {
  it('stays on the REST body until the first sync, then follows Y.Text (debounced)', async () => {
    vi.useFakeTimers();
    try {
      const s = fakeSession('# A\n');
      const r = new ReaderLive('v', 'n', { borrow: () => null, giveBack: vi.fn(), openRead: async () => s as unknown as ReaderSession, debounceMs: 50 });
      await vi.advanceTimersByTimeAsync(0);
      expect(r.text).toBeNull();
      s.sync();
      await vi.advanceTimersByTimeAsync(0);
      expect(r.text).toBe('# A\n');
      s.ytext.insert(4, 'b');
      expect(r.text).toBe('# A\n');
      await vi.advanceTimersByTimeAsync(60);
      expect(r.text).toBe('# A\nb');
      // Emptied live: renders empty, not the stale REST body.
      s.ytext.delete(0, s.ytext.length);
      await vi.advanceTimersByTimeAsync(60);
      expect(r.text).toBe('');
      r.dispose();
      expect(s.destroy).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a doc empty at sync (legacy note) keeps the REST body', async () => {
    const s = fakeSession('');
    const r = new ReaderLive('v', 'n', { borrow: () => null, giveBack: vi.fn(), openRead: async () => s as unknown as ReaderSession });
    await tick();
    s.sync('');
    await tick();
    expect(r.text).toBeNull();
    r.dispose();
  });

  it('borrows a pane’s pooled session and gives it back instead of destroying it', async () => {
    const s = fakeSession('x');
    s.sync();
    const giveBack = vi.fn();
    const openRead = vi.fn();
    const r = new ReaderLive('v', 'n', { borrow: () => s as unknown as ReaderSession, giveBack, openRead });
    await tick();
    expect(openRead).not.toHaveBeenCalled();
    expect(r.text).toBe('x');
    r.dispose();
    expect(giveBack).toHaveBeenCalledWith(s);
    expect(s.destroy).not.toHaveBeenCalled();
  });

  it('disposed before the session opened: the late session is destroyed', async () => {
    const s = fakeSession('x');
    let open!: (v: ReaderSession) => void;
    const r = new ReaderLive('v', 'n', { borrow: () => null, giveBack: vi.fn(), openRead: () => new Promise<ReaderSession>((res) => (open = res)) });
    r.dispose();
    open(s as unknown as ReaderSession);
    await tick();
    expect(s.destroy).toHaveBeenCalledTimes(1);
  });

  it('no account / offline: stays on the REST body', async () => {
    const r = new ReaderLive('v', 'n', { borrow: () => null, giveBack: vi.fn(), openRead: async () => null });
    await tick();
    expect(r.text).toBeNull();
    r.dispose();
  });
});
