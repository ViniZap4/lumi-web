// Formatting and error text for the book settings modal (copy in the
// `bookSettings` catalog).

import { CAPABILITY_CATALOGUE, hasCapability } from '../../lib/capabilities.ts';
import { ApiError, type FederationInvite, type Invite } from '../../lib/types.ts';
import tb from '../../lib/i18n/catalog/bookSettings.ts';
import { fmt, formatDate } from '../../lib/i18n/core.svelte.ts';
import { errorMessage } from '../../lib/error-message.ts';

/** The fixed name the server gives a group of another organization in a
 *  book's grants (SPEC-ENTERPRISE §22.2 rule 1): matched, never shown. */
export const MASKED_GROUP = 'Grupo de outra organização';

/** Invite states: the wire-ish key doubles as a CSS class (`state-<key>`); show `inviteStateText`. */
export type InviteState = keyof typeof tb.inviteState;

/** The localized label of an invite state. */
export function inviteStateText(state: InviteState): string {
  return tb.inviteState[state];
}

export function defaultExpiresAtInputValue(): string {
  // 7 days from now, formatted for <input type="datetime-local">
  // which expects local time without a Z suffix.
  const d = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function memberErrorText(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code === 'owner_protected') {
      return tb.errors.ownerProtected;
    }
    return errorMessage(e);
  }
  return errorMessage(e);
}

export function transferErrorText(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 403) return tb.errors.transferOwnerOnly;
    switch (e.code) {
      case 'user_id_required':
        return tb.errors.pickMember;
      case 'validation':
        return tb.errors.notMember;
      default:
        return errorMessage(e);
    }
  }
  return errorMessage(e);
}

export function copyErrorText(e: unknown, recipient: string): string {
  if (e instanceof ApiError) {
    switch (e.code) {
      case 'recipient_not_found':
        return fmt(tb.errors.recipientNotFound, { name: recipient });
      case 'recipient_username_required':
        return tb.errors.recipientRequired;
      case 'capability_missing':
        return tb.errors.noExport;
      default:
        return errorMessage(e);
    }
  }
  return errorMessage(e);
}

export function fedErrorText(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code === 'capability_missing' || e.code === 'forbidden') {
      return tb.errors.forbidden;
    }
    if (e.code === 'conflict') {
      return tb.errors.fedRevoked;
    }
    return errorMessage(e);
  }
  return errorMessage(e);
}

export function fedInviteStateLabel(i: FederationInvite): InviteState {
  if (i.revoked) return 'revoked';
  if (i.used) return 'used';
  if (i.expires_at && new Date(i.expires_at).getTime() <= Date.now()) return 'expired';
  return 'active';
}

export function isFedInviteActive(i: FederationInvite): boolean {
  return fedInviteStateLabel(i) === 'active';
}

export function fmtDate(s: string | null | undefined): string {
  if (!s) return '—';
  return formatDate(s, { dateStyle: 'medium' }) || '—';
}

/** With the hour, for the title of what shows `fmtDate`. */
export function fmtMoment(s: string | null | undefined): string {
  if (!s) return '—';
  return formatDate(s, { dateStyle: 'medium', timeStyle: 'short' }) || '—';
}

export function isInviteActive(i: Invite): boolean {
  if (i.revoked_at) return false;
  if (i.use_count >= i.max_uses) return false;
  return new Date(i.expires_at).getTime() > Date.now();
}

export function inviteStateLabel(i: Invite): InviteState {
  if (i.revoked_at) return 'revoked';
  if (i.use_count >= i.max_uses) return 'exhausted';
  if (new Date(i.expires_at).getTime() <= Date.now()) return 'expired';
  return 'active';
}

/** What a role allows, in words. A code this client doesn't know (or an
 *  aggregate like `note.*`) covers what it matches, else shows as it came. */
export function capsLabels(caps: string[]): string[] {
  if (caps.includes('*')) return [];
  return [...new Set(caps.flatMap((c) => {
    const known = CAPABILITY_CATALOGUE.filter((d) => hasCapability([c], d.id)).map((d) => d.label);
    return known.length ? known : [c];
  }))];
}

export function capsSummary(caps: string[]): string {
  if (caps.length === 0) return tb.caps.none;
  if (caps.includes('*')) return tb.caps.all;
  if (caps.length === 1) return capsLabels(caps).join(' · ');
  return fmt(tb.caps.many, { n: caps.length });
}
