// What a peer says about itself in a note (awareness `user`) is untrusted:
// the server relays it without reading it. Everything that is drawn from it
// passes here first (docs/CRDT-CLIENT-PROTOCOL.md §4.5).

/** Carets drawn, and name tags and discs shown, at most. */
export const MAX_CARETS = 50;
export const MAX_NAMES = 20;
const MAX_NAME = 80;

const HEX = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i;

/** `#rrggbb` or `#rrggbbaa`, else `fallback`: these go into style strings. */
export const safeColor = (v: unknown, fallback: string): string => (typeof v === 'string' && HEX.test(v) ? v : fallback);

// Controls and line breaks; then what is not seen or turns the text around,
// and halves of a character. (U+200D stays: emoji are joined with it.)
const BREAKS = /[\0-\x1f\x7f-\x9f\u2028\u2029]+/g;
const HIDDEN = /[\u061c\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff\ud800-\udfff]/gu;

/** A name of one line and at most 80 UTF-16 units, else `fallback`. */
export function peerName(v: unknown, fallback: string): string {
  if (typeof v !== 'string') return fallback;
  // Cut first: a name can be as long as a message.
  const s = v.slice(0, 4 * MAX_NAME).replace(BREAKS, ' ').replace(HIDDEN, '').trim();
  // A half left by this cut goes the same way.
  return s.slice(0, MAX_NAME).replace(HIDDEN, '').trimEnd() || fallback;
}

/** The name this account shows the others. A username stands in for a missing
 *  display name (the server may have copied it there), but it can be an e-mail
 *  address: then only the part before the "@". */
export function publicName(user: { username: string; display_name?: string }): string {
  const name = user.display_name?.trim();
  return name && name !== user.username ? name : user.username.split('@')[0]!;
}

const PALETTE = [
  '#7aa2f7', '#bb9af7', '#7dcfff', '#9ece6a', '#e0af68',
  '#f7768e', '#f5c2e7', '#a9b1d6', '#f9e2af', '#cba6f7',
];

/** The colour of an account, the same in every client. */
export function pickColor(username: string): string {
  let h = 0;
  for (let i = 0; i < username.length; i++) h = (h * 31 + username.charCodeAt(i)) | 0;
  return PALETTE[Math.abs(h) % PALETTE.length];
}
