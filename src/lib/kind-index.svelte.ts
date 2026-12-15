// The kind index (SPEC-CORES-TIPOS §3.1): per book, path → the frontmatter
// subset kindOf needs, plus the book settings that steer it (templates and
// daily folders, issue types, folder styles). Renders do one lookup here;
// nothing reads a file, calls the network or parses frontmatter per row.
//
// Sources: the note DTO `meta` (when the server sends it, CT3), note
// bodies already loaded (note-content cache, the open note), the projects
// issue index, and GET /settings (loaded with the task statuses). Until a
// note's meta is known its kind is the path-only result (rules 1–4, 8, 9).
// Kept in memory only (never persisted): sign-out drops it with the page.
//
// The kind rules (kindstyle.ts) load in their own chunk, started when this
// module evaluates, so they stay off the startup path (PERF-BUDGETS). Until
// they land (well before the first note list answers) a row reads the
// calm path-only default: folders muted, everything else plain ink; then
// `rev` bumps and the rows re-render with their kind.

import type { FolderStyleEntry, IssueTypeEntry, KindBook, KindMeta, KindStyle } from './kindstyle.ts';
import type { NoteSummary } from './types.ts';

/** The settings fields the index reads (GET /api/vaults/:vault/settings). */
export interface KindSettingsWire {
  daily?: { folder?: string } | null;
  templates?: { folder?: string } | null;
  issue_types?: IssueTypeEntry[] | null;
  explorer?: { folders?: FolderStyleEntry[] | null } | null;
}

/** A note list entry, with the CT3 `meta` when the server sends it. */
type NoteLike = Pick<NoteSummary, 'path'> & { meta?: KindMeta | null; kind?: string };

const nfc = (s: string): string => (s ?? '').normalize('NFC').replace(/^\/+/, '');

type KindRules = Pick<typeof import('./kindstyle.ts'), 'kindOf' | 'kindMeta'>;
let rules: KindRules | null = null;

/** The calm default before the rules load (never memoised). */
const calm = (isDir: boolean): KindStyle => (isDir ? { kind: 'folder', icon: 'folder', tone: 'muted' } : { kind: 'note', icon: 'note', tone: 'ink' });

class KindIndex {
  /** Bumped (in a microtask) when a book's config or a known kind changed. */
  rev = $state(0);
  private books = new Map<string, KindBook>();
  private metas = new Map<string, Map<string, KindMeta | null>>();
  private memo = new Map<string, KindStyle>();
  private pending = false;
  /** The folder style picker's draft (SPEC-CORES-TIPOS §7.5: every row previews live). */
  private preview = new Map<string, readonly FolderStyleEntry[]>();
  /** Books whose note list carries the CT3 `meta` (absent = no keys). */
  private metaBooks = new Set<string>();
  /** Bodies learned before the rules loaded (replayed once they do). */
  private early: [string, string, Record<string, unknown> | null | undefined][] = [];
  /** Resolves once the kind rules are loaded (tests await it). */
  readonly ready: Promise<void>;

  constructor() {
    this.ready = import('./kindstyle.ts').then((m) => {
      rules = m;
      const early = this.early;
      this.early = [];
      for (const [v, p, fm] of early) this.learn(v, p, fm);
      this.bump();
    });
  }

  private bump(): void {
    this.memo.clear();
    if (this.pending) return;
    this.pending = true;
    // Learning happens inside derived reads (a row's icon): never write
    // reactive state there.
    queueMicrotask(() => {
      this.pending = false;
      this.rev++;
    });
  }

  /** The book config kindOf uses (defaults until the settings load). */
  book(vaultID: string | null | undefined): KindBook {
    void this.rev;
    const b = (vaultID && this.books.get(vaultID)) || {};
    const p = vaultID ? this.preview.get(vaultID) : undefined;
    return p ? { ...b, folders: p } : b;
  }

  /** The book's stored `explorer.folders` (never the picker's draft). */
  folders(vaultID: string | null | undefined): readonly FolderStyleEntry[] {
    void this.rev;
    return (vaultID && this.books.get(vaultID)?.folders) || [];
  }

  /** The picker's live draft (null: back to the stored styles). */
  previewFolders(vaultID: string, list: readonly FolderStyleEntry[] | null): void {
    if (list) this.preview.set(vaultID, list);
    else if (!this.preview.delete(vaultID)) return;
    this.bump();
  }

  /** Optimistic `explorer.folders` after a write or a folder move/delete
   *  (§7.4); the next settings answer confirms it. */
  setFolders(vaultID: string, list: readonly FolderStyleEntry[]): void {
    const prev = this.books.get(vaultID) ?? {};
    if (JSON.stringify(prev.folders ?? []) === JSON.stringify(list)) return;
    this.books.set(vaultID, { ...prev, folders: list.length ? [...list] : null });
    this.bump();
  }

  /** The book's restricted folders (SPEC-ENTERPRISE §8.9, lib/folder-rules.ts). */
  setRestricted(vaultID: string, prefixes: readonly string[]): void {
    const prev = this.books.get(vaultID) ?? {};
    const next = prefixes.length ? [...prefixes] : null;
    if (JSON.stringify(prev.restricted ?? null) === JSON.stringify(next)) return;
    this.books.set(vaultID, { ...prev, restricted: next });
    this.memo.clear();
    this.bump();
  }

  /** A note list page (GET /notes, /changes): the CT3 `meta` feeds the
   *  index (§3.1). Once a book's list carries `meta`, an entry without it
   *  has none of the keys (its frontmatter lost them). */
  learnList(vaultID: string | null | undefined, list: readonly NoteLike[]): void {
    if (!vaultID || !list.length) return;
    if (!this.metaBooks.has(vaultID) && list.some((n) => n.meta !== undefined)) this.metaBooks.add(vaultID);
    if (!this.metaBooks.has(vaultID)) return;
    let m = this.metas.get(vaultID);
    if (!m) this.metas.set(vaultID, (m = new Map()));
    let changed = false;
    for (const n of list) {
      if (!n.path) continue;
      const p = nfc(n.path);
      const meta = n.meta ?? null;
      const had = m.has(p);
      if (had && JSON.stringify(m.get(p) ?? null) === JSON.stringify(meta)) continue;
      m.set(p, meta);
      if (had || meta) changed = true;
    }
    if (changed) this.bump();
  }

  /** Book settings arrived (GET or PATCH /settings). */
  configure(vaultID: string, w: KindSettingsWire | null | undefined): void {
    if (!w) return;
    // Only the fields the answer carries (a projects read sends issue_types alone).
    const prev = this.books.get(vaultID) ?? {};
    const next: KindBook = { ...prev };
    if ('templates' in w) next.templates_folder = w.templates?.folder || undefined;
    if ('daily' in w) next.daily_folder = w.daily?.folder || null;
    if ('issue_types' in w) next.issue_types = Array.isArray(w.issue_types) && w.issue_types.length ? w.issue_types : null;
    if ('explorer' in w) next.folders = Array.isArray(w.explorer?.folders) ? w.explorer!.folders : null;
    const cur = this.books.get(vaultID);
    if (cur && JSON.stringify(cur) === JSON.stringify(next)) return;
    this.books.set(vaultID, next);
    this.bump();
  }

  /** A note's frontmatter is known (a body was loaded). */
  learn(vaultID: string | null | undefined, path: string | null | undefined, frontmatter: Record<string, unknown> | null | undefined): void {
    if (!vaultID || !path) return;
    if (!rules) {
      if (this.early.length < 2000) this.early.push([vaultID, path, frontmatter]);
      return;
    }
    this.learnMeta(vaultID, path, rules.kindMeta(frontmatter));
  }

  learnMeta(vaultID: string, path: string, meta: KindMeta | null): void {
    let m = this.metas.get(vaultID);
    if (!m) this.metas.set(vaultID, (m = new Map()));
    const p = nfc(path);
    const had = m.has(p);
    const cur = m.get(p) ?? null;
    if (had && JSON.stringify(cur) === JSON.stringify(meta)) return;
    m.set(p, meta);
    // A plain note learned plain changes nothing on screen.
    if (!had && !meta) return;
    this.bump();
  }

  /** Issue rows of the projects index: their kind without a body. */
  learnIssues(vaultID: string, rows: readonly { path: string; type?: string }[]): void {
    for (const r of rows) if (r.path) this.learnMeta(vaultID, r.path, { lumi: 'issue', ...(r.type ? { type: r.type } : {}) });
  }

  forget(vaultID?: string): void {
    if (vaultID) {
      this.metas.delete(vaultID);
      this.books.delete(vaultID);
      this.preview.delete(vaultID);
      this.metaBooks.delete(vaultID);
    } else {
      this.metas.clear();
      this.books.clear();
      this.preview.clear();
      this.metaBooks.clear();
    }
    this.bump();
  }

  /** The meta of a path, when known. */
  metaOf(vaultID: string | null | undefined, path: string): KindMeta | null | undefined {
    return vaultID ? this.metas.get(vaultID)?.get(nfc(path)) : undefined;
  }

  /** The style of an item of a book (read `rev` to re-render on changes). */
  styleOf(vaultID: string | null | undefined, path: string, isDir = false, meta?: KindMeta | null): KindStyle {
    // A reactive read: templates and deriveds that ask re-run when it changes.
    void this.rev;
    if (!rules) return calm(isDir);
    const key = `${vaultID ?? ''}\u0000${path}\u0000${isDir ? 1 : 0}`;
    if (meta === undefined) {
      const hit = this.memo.get(key);
      if (hit) return hit;
    }
    const m = meta !== undefined ? meta : isDir ? null : (this.metaOf(vaultID, path) ?? null);
    const s = rules.kindOf({ path, is_dir: isDir, meta: m }, this.book(vaultID));
    if (meta === undefined) {
      if (this.memo.size > 4000) this.memo.clear();
      this.memo.set(key, s);
    }
    return s;
  }

  /** A note list entry (its CT3 `meta` wins; a `.canvas` kind too). */
  noteStyle(vaultID: string | null | undefined, n: NoteLike | null | undefined, frontmatter?: Record<string, unknown> | null): KindStyle {
    const path = n?.path ?? '';
    void this.rev;
    if (!rules) return calm(false);
    // Never learns here (a render): two surfaces holding different copies
    // of a frontmatter would otherwise bounce the index forever.
    if (n?.kind === 'canvas' && !/\.canvas$/i.test(path)) return rules.kindOf({ path: path + '.canvas' }, this.book(vaultID));
    const meta = n?.meta !== undefined ? n.meta : frontmatter ? rules.kindMeta(frontmatter) : undefined;
    return this.styleOf(vaultID, path, false, meta);
  }
}

export const kinds = new KindIndex();
