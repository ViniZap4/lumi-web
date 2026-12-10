// Folder styles (SPEC-CORES-TIPOS §7): editing `explorer.folders`, the
// book setting that colours and decorates folder rows. Pure list edits
// plus the one write path: PATCH /api/vaults/:vault/settings
// `{explorer: {folders}}` (the server validates with ValidateFolderStyles
// and needs vault.manage). The web has bound books only, so there is no
// `.lumi/book.yaml` writer here. Loaded with the picker / the settings
// section and, after a folder move, from the explorer (lazy chunks).

import { books } from './books.svelte.ts';
import { auth } from './auth.svelte.ts';
import { vaultMembers } from './vaultmembers.svelte.ts';
import { kinds, type KindSettingsWire } from './kind-index.svelte.ts';
import { getBookSettings, patchBookSettings, type BookSettings } from './dates/settings-api.ts';
import { rewriteFolderStyles, validateFolderStyles, type FolderStyleEntry } from './kindstyle.ts';
import { folderStylesTouched } from './fileops.ts';
import { normalizePath } from './notetree.ts';
import { ApiError } from './types.ts';

/** What the picker edits for one folder. Absent tone/icon = none. */
export interface FolderStyleDraft {
  tone?: string | null;
  icon?: string | null;
  /** false = "Aplicar às subpastas" off. */
  inherit?: boolean;
}

/** The list with `path`'s entry replaced (null / an empty draft removes
 *  it). Order is kept; a new entry goes last. `inherit` is stored only
 *  when false (the default is true). */
export function setFolderStyle(list: readonly FolderStyleEntry[], path: string, d: FolderStyleDraft | null): FolderStyleEntry[] {
  const tone = d?.tone || undefined;
  const icon = d?.icon && d.icon !== 'folder' ? d.icon : undefined;
  const entry: FolderStyleEntry | null = tone || icon ? { path, ...(tone ? { tone } : {}), ...(icon ? { icon } : {}), ...(d?.inherit === false && tone ? { inherit: false } : {}) } : null;
  const i = list.findIndex((e) => e.path === path);
  if (i < 0) return entry ? [...list, entry] : [...list];
  const out = [...list];
  if (entry) out[i] = entry;
  else out.splice(i, 1);
  return out;
}

/** The entry of `path` itself (its own style, not the inherited one). */
export function ownEntry(list: readonly FolderStyleEntry[], path: string): FolderStyleEntry | null {
  return list.find((e) => e.path === path) ?? null;
}

/** Folders the book has (from note paths), for "pasta ausente". */
export function existingFolders(paths: readonly string[]): Set<string> {
  const out = new Set<string>();
  for (const p of paths) {
    const segs = p.split('/');
    for (let i = 1; i < segs.length; i++) out.add(segs.slice(0, i).join('/'));
  }
  return out;
}

/** Load the book's members (for canStyleFolders). Not from a derived. */
export function loadMembers(vaultID: string): void {
  if (vaultMembers.vaultID !== vaultID) void vaultMembers.openVault(vaultID);
}

/** May the signed-in user write folder styles? `null` = not known yet
 *  (the member list is loading); a write's 403 settles it too. A pure
 *  read: call loadMembers first. */
export function canStyleFolders(vaultID: string): boolean | null {
  if (books.isReadOnly(vaultID)) return false;
  if (vaultMembers.vaultID !== vaultID || !vaultMembers.members.length) return null;
  return vaultMembers.userHasCapability(auth.user?.id, 'vault.manage');
}

export type SaveResult = { ok: true } | { ok: false; denied?: boolean; message: string };

type SettingsWire = BookSettings & KindSettingsWire;

/** One settings write: validates, PATCHes, then stores the answer in the
 *  kind index (every row re-renders). */
export async function saveFolderStyles(vaultID: string, list: readonly FolderStyleEntry[]): Promise<SaveResult> {
  const v = validateFolderStyles(list);
  if (!v.ok) return { ok: false, message: v.error };
  const client = books.clientForVault(vaultID);
  if (!client) return { ok: false, message: 'offline' };
  try {
    const res = (await patchBookSettings(client, vaultID, { explorer: { folders: [...list] } })) as SettingsWire;
    // Older servers echo settings without `explorer`: keep what was sent.
    if (res && 'explorer' in res) kinds.configure(vaultID, res);
    else kinds.setFolders(vaultID, list);
    return { ok: true };
  } catch (e) {
    const denied = e instanceof ApiError && (e.status === 403 || e.code === 'capability_missing');
    const message = e instanceof ApiError ? (e.body?.message_pt ?? e.body?.message ?? e.message) : String(e);
    return { ok: false, denied, message };
  }
}

/** `explorer.folders` after folder `from` moves to `to` (or is deleted,
 *  `to: null`), SPEC-CORES-TIPOS §7.4: every entry at or under `from`
 *  follows (or goes). Runs in the same operation as the move. */
export function folderStylesAfterMove(list: readonly FolderStyleEntry[], from: string, to: string | null): { list: FolderStyleEntry[]; changed: boolean } {
  if (!folderStylesTouched(list, from)) return { list: [...list], changed: false };
  return { list: rewriteFolderStyles(list, normalizePath(from), to == null ? null : normalizePath(to)), changed: true };
}

/** A folder moved (`to`) or was deleted (`to: null`) on a bound book
 *  (§7.4). The rows follow at once; the server rewrites the setting in
 *  the move itself. When its answer still names the old path (an older
 *  server, or a move made of single note moves) a book admin's client
 *  writes the rewrite; otherwise the entries read as "pasta ausente". */
export async function followFolderMove(vaultID: string, from: string, to: string | null): Promise<void> {
  const local = folderStylesAfterMove(kinds.folders(vaultID), from, to);
  if (!local.changed) return;
  kinds.setFolders(vaultID, local.list);
  const client = books.clientForVault(vaultID);
  if (!client) return;
  try {
    const cur = (await getBookSettings(client, vaultID)) as SettingsWire;
    const stored = Array.isArray(cur?.explorer?.folders) ? cur.explorer!.folders! : null;
    if (!stored) return;
    const next = folderStylesAfterMove(stored, from, to);
    if (!next.changed) return kinds.configure(vaultID, cur);
    if (canStyleFolders(vaultID) === false) return kinds.configure(vaultID, cur);
    await saveFolderStyles(vaultID, next.list);
  } catch {
    /* cosmetic: the move already happened */
  }
}
