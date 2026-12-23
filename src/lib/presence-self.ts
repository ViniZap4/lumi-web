// How the windows of one account know each other in a note, without telling
// the others who it is: a username can be an e-mail address (LUMI-406,
// docs/CRDT-CLIENT-PROTOCOL.md §4.5).
//
// The value is a short hash of the account's id (random, given by the server),
// the book and the note. It does not reveal the id, and differs in every note.
//
// It is a hint, not a proof. Everybody in the note sees it, so somebody can
// copy it and appear here as "Você, em outro lugar". That costs a label: their
// caret has no name until it is pointed at, and then the wrong one. Their
// disc in the note bar still shows the name they publish, as before. Nothing
// else may read it: no permission, no authorship, no filter.

/** 16 hex digits, or null where the browser has no WebCrypto (plain http) or
 *  the account no id: the field is left out, and the name is shown. */
export async function presenceSelf(userId: string, vaultId: string, noteId: string): Promise<string | null> {
  if (!userId || !globalThis.crypto?.subtle) return null;
  try {
    const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(['lumi-presence/1', userId, vaultId, noteId].join('\0')));
    return Array.from(new Uint8Array(d, 0, 8), (b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return null;
  }
}
