// Localized presentation of one federation link (book settings → Federação),
// pure so it is testable and portable. Mirrors (M2): lag, pending
// deletes, the erasure SLA warning, integrity checks; M3 publish policy.

import type { FederatedMember, Federation, PublishPolicy } from './types.ts';
import { fmt, plural, formatDate } from './i18n/core.svelte.ts';
import t from './i18n/catalog/syncPanel.ts';

export interface FederationRowView {
  /** "Origem" | "Seguidor" | "Espelho" (this server's side). */
  role: string;
  /** "Réplica" | "Espelho somente leitura". */
  mode: string;
  status: string;
  lines: string[];
  /** Shown as an alert (LGPD erasure lagging). */
  warning: string | null;
}

function when(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : formatDate(d, { dateStyle: 'short', timeStyle: 'medium' });
}

export function publishLabel(p: PublishPolicy | null | undefined): string | null {
  if (!p?.allowed) return null;
  const f = t.federation;
  const scope = p.scope === 'all' ? f.scopeAll : p.scope.startsWith('folder:') ? fmt(f.scopeFolder, { folder: p.scope.slice(7) }) : f.scopeMarked;
  return fmt(f.publish, { scope }) + (p.index ? f.indexed : f.notIndexed);
}

/** Paused since the book changed organization: somebody who may federate it
 *  resumes it. Other pauses are the server administrator's to end. */
export function waitsForResume(f: Federation): boolean {
  return f.status === 'active' && f.paused === true && f.pause_reason === 'org_changed';
}

const origin = (url: string): string => {
  try {
    return new URL(url).origin;
  } catch {
    return url;
  }
};

/** The book's people who come from the link's server (`user@https://server`). */
export function peopleOfPeer(f: Federation, members: readonly FederatedMember[]): FederatedMember[] {
  const peer = origin(f.peer_url);
  return members.filter((m) => origin(m.member_key.slice(m.member_key.indexOf('@') + 1)) === peer);
}

export function federationRowView(f: Federation): FederationRowView {
  const tf = t.federation;
  const mirror = f.mode === 'mirror';
  const home = f.role === 'home';
  const role = home ? tf.home : mirror ? tf.mirror : tf.follower;
  const lines: string[] = [];
  let warning: string | null = null;
  if (mirror && home) {
    const lag = f.lag_seq ?? 0;
    lines.push(
      lag > 0
        ? fmt(tf.lag, { changes: plural(tf.changes, lag), acked: f.mirror_acked_seq ?? 0, head: f.head_seq ?? 0 })
        : tf.inSync,
    );
    const pd = f.pending_deletes ?? 0;
    if (pd > 0) {
      const since = when(f.oldest_pending_delete_at);
      lines.push(since ? fmt(tf.pendingDeletesSince, { n: pd, since }) : fmt(tf.pendingDeletes, { n: pd }));
    }
    if (f.erasure_lagging) warning = tf.erasureLagging;
  } else if (mirror) {
    lines.push(fmt(tf.homeAt, { n: f.home_seq ?? 0 }));
    if (f.promoted) lines.push(tf.promoted);
    const ia = when(f.last_integrity_at);
    lines.push(ia ? fmt(tf.integrity, { at: ia }) : tf.integrityNever);
  } else if (home) {
    lines.push(fmt(tf.replication, { n: f.last_acked_seq }));
  }
  const pub = publishLabel(f.publish);
  if (pub) lines.push(pub);
  if (f.paused) lines.push(waitsForResume(f) ? tf.pausedOrg : tf.paused);
  const contact = when(f.last_contact_at);
  if (contact) lines.push(fmt(tf.lastContact, { at: contact }));
  if (f.jurisdiction) lines.push(fmt(tf.jurisdiction, { j: f.jurisdiction }));
  const status = (tf.status as Record<string, string>)[f.status] ?? f.status;
  return { role, mode: mirror ? tf.modeMirror : tf.modeReplica, status, lines, warning };
}
