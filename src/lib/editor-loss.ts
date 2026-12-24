// What an open editor does with its text when the note is not its own any
// more: another history has the id, or the server says the note is gone.
// Rare, so it is a chunk of its own; precached, so it is there offline too.
// Where it does not load, the session keeps the text stored.

import { FATAL_CLOSE_CODES, LINEAGE_CLOSE_CODE, type EditorSession } from './editor-session.svelte.ts';
import { LINEAGE_REASON } from './lineage.ts';
import { moveReplica, type LossVerdict } from './note-loss.ts';
import { scopeKey, type ConflictCopy } from './offline-store.ts';

/** `text` as a conflict copy; null when it could not be stored. */
async function copyOf(s: EditorSession, text: string, reason: ConflictCopy['reason']): Promise<ConflictCopy | null> {
  const { store, key, title } = s.offline!;
  const { vaultID, noteID } = key;
  const scope = scopeKey(key.origin, key.userID);
  return store.addConflict({ scope, vaultID, noteID, title: title?.() ?? null, text, session: s.persistence!.session, reason }).catch(() => null);
}

/** The server holds a different CRDT history for this note. The local text
 *  (unless it is what the server has now) becomes a conflict copy; the replica
 *  goes and the session stops. Never merges. */
export async function otherHistory(s: EditorSession, reason: keyof typeof LINEAGE_REASON, serverText: string | null): Promise<void> {
  const off = s.offline;
  const p = s.persistence;
  if (!off || !p || s.lineageConflict || s.isWiped) return;
  const text = s.freeze();
  let copy: ConflictCopy | null = null;
  if (text !== '' && text !== serverText) {
    copy = await copyOf(s, text, 'lineage');
    if (s.isWiped) return;
    if (!copy) s.handOver();
  }
  await p.discardStored();
  s.unsent = false;
  s.lineageConflict = { reason: LINEAGE_REASON[reason], copy };
  if (copy) off.onConflict?.(copy);
  s.stop(FATAL_CLOSE_CODES[LINEAGE_CLOSE_CODE]);
}

/** Unsent text becomes a conflict copy only when the server says the note was
 *  deleted (SPEC-ENTERPRISE §8.8): a hidden note's replica is dropped without
 *  a copy, a re-keyed one moves to its new id, and one nobody explains stays
 *  stored, off the screen, for a later decision. `was`: unsent when it was
 *  refused; what is typed while this file and the answer load counts too. */
export async function noteGone(s: EditorSession, was: boolean): Promise<void> {
  const off = s.offline!;
  const p = s.persistence!;
  if (s.isWiped) return; // while this file loaded
  const unsent = (): boolean => was || p.unsent;
  let verdict: LossVerdict = { kind: 'copy' };
  if (off.goneVerdict) {
    try {
      verdict = await off.goneVerdict();
    } catch {
      // The server refused the note already: off the screen, asked again.
      verdict = { kind: 'withhold', unsure: {} };
    }
  }
  if (s.isWiped) return;
  const stays = verdict.kind === 'keep' || verdict.kind === 'withhold';
  if (unsent() && (stays || verdict.kind === 'move')) {
    await p.flush();
    if (s.isWiped) return;
    if (!p.stored && verdict.kind === 'move') s.handOver();
  }
  if (verdict.kind === 'withhold') return s.withhold(verdict.unsure);
  if (verdict.kind === 'keep') {
    s.goneUnknown = true;
    return;
  }
  if (verdict.kind === 'move') {
    s.freeze();
    await p.close();
    await moveReplica(off.store, off.key, verdict.newID);
    s.unsent = false;
    s.updatePending();
    return;
  }
  // What was typed while we asked is in it.
  let text = s.freeze();
  if (s.isDestroyed) {
    // The session ended meanwhile: its last write holds the newest text.
    await p.close();
    text = (await off.store.loadReplica(off.key, false).catch(() => null))?.text ?? text;
    if (s.isWiped) return;
  }
  if (verdict.kind === 'drop') {
    s.hide();
    await p.discardStored();
    await off.onAccessLost?.();
  } else if (unsent() && text !== '') {
    const copy = await copyOf(s, text, 'deleted');
    if (s.isWiped) return;
    if (copy) off.onConflict?.(copy);
    else off.onRescue?.({ vaultID: off.key.vaultID, noteID: off.key.noteID, title: off.title?.() ?? null, text });
  }
  // After the copy: a tab that closes in between loses nothing. Also when
  // the session ended while we asked: its last write is what is stored.
  await p.discardStored();
  s.unsent = false;
  s.updatePending();
}
