// Being in the room of a note that is not open as text (a project's note behind
// its board). A pane that edits the note already has a live session: its
// awareness is shared, so there is one socket. Otherwise a room of its own
// (lib/presence-room.ts), one per note however many views show it, closed with
// the last of them.

import { editorPool, planSession, sessionOver } from './editor-boot.ts';
import { quietEcho, type LiveAwareness, type LiveProvider } from './live-presence.ts';
import { PresenceRoom } from './presence-room.ts';

export interface Joined {
  awareness: LiveAwareness;
  /** The connection under it ended for good or belongs to another account:
   *  join again. Reactive for a session. */
  over(): boolean;
  leave(): void;
}

const rooms = new Map<string, { room: PresenceRoom; views: number }>();

export async function joinRoom(vaultID: string, noteID: string): Promise<Joined | null> {
  const live = editorPool.peek(vaultID, noteID);
  if (live) {
    const s = editorPool.acquire(vaultID, noteID, () => live);
    quietEcho(s.provider as unknown as LiveProvider);
    return { awareness: s.provider.awareness as unknown as LiveAwareness, over: () => s.stopped || sessionOver(s), leave: () => editorPool.release(s, { defer: true }) };
  }
  const plan = await planSession(vaultID, noteID, { bare: true });
  if (typeof plan === 'string') return null;
  const { scope, readOnly } = plan.options;
  const key = [scope, vaultID, noteID, readOnly].join('\0');
  let r = rooms.get(key);
  if (!r || r.room.stopped) {
    r = { room: new PresenceRoom({ ...plan.options, vaultID, noteID, user: plan.user, readOnly: !!readOnly, fetchTicket: plan.options.fetchTicket!, getToken: plan.options.getToken! }), views: 0 };
    rooms.set(key, r);
  }
  const mine = r;
  mine.views++;
  let left = false;
  return {
    awareness: mine.room.awareness as unknown as LiveAwareness,
    // It said no for good: asking again would only be told the same.
    over: () => false,
    leave: () => {
      if (left) return;
      left = true;
      if (--mine.views) return;
      if (rooms.get(key) === mine) rooms.delete(key);
      mine.room.destroy();
    },
  };
}
