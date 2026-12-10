// "Conversas" in Início (docs/SPEC-QUADRO-VIVO §10.3): open threads you
// started, replied to or were mentioned in, newest first. Fed by the
// account feed's `comment.added` (ids only, never text: the view reads the
// note); the read state is per device (localStorage). Small and eager: the
// shell's sync hands it events, Início reads `list`.

import type { CommentAddedEvent } from '../feed.ts';

export interface Conversation {
  account: string;
  vault: string;
  note: string;
  /** The thread's root comment id. */
  thread: string;
  at: string;
  unread: boolean;
  /** Why it is yours: you wrote in it or were mentioned. */
  why: 'mine' | 'mention';
}

const KEY = 'lumi.home.conversations';
const MAX = 40;

function load(): Conversation[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? (v as Conversation[]).filter((c) => c && typeof c.note === 'string' && typeof c.vault === 'string').slice(0, MAX) : [];
  } catch {
    return [];
  }
}

class Conversations {
  list = $state<Conversation[]>(load());

  private save(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.list));
    } catch {
      /* private mode */
    }
  }

  /** A `comment.added` on a book bound to `account` (whose user is `me`). */
  onFeed(account: string, me: string | undefined, ev: CommentAddedEvent): void {
    const thread = ev.re || ev.comment_id;
    const known = this.list.find((c) => c.vault === ev.vault_id && c.note === ev.note_id && c.thread === thread);
    const byMe = !!me && ev.author_id === me;
    const mention = !!me && ev.mentions.includes(me);
    if (!known && !byMe && !mention) return;
    const why: Conversation['why'] = known?.why === 'mine' || byMe ? 'mine' : 'mention';
    const row: Conversation = { account, vault: ev.vault_id, note: ev.note_id, thread, at: ev.created_at || new Date().toISOString(), unread: !byMe, why };
    this.list = [row, ...this.list.filter((c) => c !== known)].slice(0, MAX);
    this.save();
  }

  markRead(vault: string, note: string): void {
    let changed = false;
    this.list = this.list.map((c) => (c.vault === vault && c.note === note && c.unread ? ((changed = true), { ...c, unread: false }) : c));
    if (changed) this.save();
  }

  /** Sign-out / revoked book: forget its rows (LGPD, like the replicas). */
  forget(pred: (c: Conversation) => boolean): void {
    this.list = this.list.filter((c) => !pred(c));
    this.save();
  }
}

export const conversations = new Conversations();
