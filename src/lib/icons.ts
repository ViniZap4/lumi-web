// One registry of per-type icons (SPEC-NAVEGACAO §6): the ids are the
// contract shared with the Apple (SF Symbols) and TUI (Nerd Font / ASCII)
// clients; the drawing is per platform. Web: 16×16 stroke paths on
// `currentColor` (stroke-width 1.2), the same style as lib/note-icons.ts,
// no icon library. Held to spec/vectors/icons by icons.test.ts.

export const ICON_IDS = [
  'note', 'note.daily', 'note.template', 'folder', 'book', 'book.bound', 'book.mirror', 'project', 'project.overview',
  'issue.epic', 'issue.feature', 'issue.task', 'issue.bug', 'issue.chore', 'issue.unknown', 'cycle', 'release',
  // SPEC-CORES-TIPOS §5.1 (issue presets) and §7.2 (folder icons).
  'issue.hotfix', 'issue.test', 'issue.docs',
  'folder.star', 'folder.archive', 'folder.inbox', 'folder.people', 'folder.code', 'folder.media', 'folder.journal',
  // SPEC-ENTERPRISE §8: a restricted folder (server-derived, never a picker choice).
  'folder.lock',
  'canvas', 'board', 'view.table', 'view.calendar', 'sheet', 'slides',
  'attachment.image', 'attachment.pdf', 'attachment.audio', 'attachment.video', 'attachment.archive', 'attachment.other',
  'link.external', 'link.note', 'link.commit', 'link.pr', 'link.repo',
] as const;
export type IconId = (typeof ICON_IDS)[number];

export interface IconDef {
  path: string;
  /** Filled at low opacity (folders). */
  fill?: boolean;
  /** A dashed outline (an unregistered type). */
  dash?: boolean;
  /** A small mark in the lower right: bound to a server / one-way mirror. */
  corner?: 'sync' | 'mirror';
}

const BOOK = 'M3.5 2.5h7a2 2 0 0 1 2 2v9h-7a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2z M3.5 11.5a2 2 0 0 1 2-2h7';
const PAGE = 'M4.5 2h4.6L12 4.9v8.6a.5.5 0 0 1-.5.5h-7a.5.5 0 0 1-.5-.5v-11a.5.5 0 0 1 .5-.5z';

/** The glyphs the shell always draws (explorer, top bar, book rows). */
export const ICONS_CORE: Partial<Record<IconId, IconDef>> = {
  note: { path: PAGE + ' M9 2v3h3' },
  folder: { path: 'M2 4.5A1.5 1.5 0 0 1 3.5 3h2.8l1.4 1.5h4.8A1.5 1.5 0 0 1 14 6v5.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5z', fill: true },
  book: { path: BOOK },
  'book.bound': { path: BOOK, corner: 'sync' },
  'book.mirror': { path: BOOK, corner: 'mirror' },
  canvas: { path: 'M2.5 3.5h4v3h-4z M9.5 2.5h4v3h-4z M7 10h4v3.5H7z M6.5 5l3-1 M4.5 6.5 7.5 10 M11.5 5.5 9.5 10' },
  board: { path: 'M2.5 2.5h3v11h-3z M6.5 2.5h3v7h-3z M10.5 2.5h3v9h-3z' },
};

// ---- type resolution ---------------------------------------------------------------

/** Extension → attachment icon; mirrors spec/vectors/icons `attachment_extensions`. */
export const ATTACHMENT_EXTENSIONS: Readonly<Record<string, readonly string[]>> = {
  image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'heic', 'avif'],
  pdf: ['pdf'],
  audio: ['mp3', 'm4a', 'wav', 'ogg', 'flac'],
  video: ['mp4', 'mov', 'webm', 'mkv'],
  archive: ['zip', 'tar', 'gz', 'tgz', '7z'],
};
const EXT_TO_KIND = new Map<string, string>(Object.entries(ATTACHMENT_EXTENSIONS).flatMap(([k, exts]) => exts.map((e) => [e, k] as const)));

/** An attachment by file name (case-insensitive extension). */
export function attachmentIcon(name: string): IconId {
  const m = /\.([^./\\]+)$/.exec(name);
  const k = m ? EXT_TO_KIND.get(m[1].toLowerCase()) : undefined;
  return k ? (`attachment.${k}` as IconId) : 'attachment.other';
}

const ISSUE_DEFAULT = new Map<string, IconId>([
  ['epic', 'issue.epic'], ['feature', 'issue.feature'], ['task', 'issue.task'], ['bug', 'issue.bug'], ['chore', 'issue.chore'],
  ['hotfix', 'issue.hotfix'], ['test', 'issue.test'], ['teste', 'issue.test'], ['docs', 'issue.docs'],
]);

/** An issue type id → its icon. `registry` carries `issue_types[].icon`
 *  overrides (an id of this table); an unregistered type is `issue.unknown`. */
export function issueIconId(type: string | null | undefined, registry?: ReadonlyMap<string, IconId>): IconId {
  if (!type) return 'issue.unknown';
  return registry?.get(type) ?? ISSUE_DEFAULT.get(type) ?? 'issue.unknown';
}

/** A registry `icon` value, when it names one of the ids above. */
export function asIconId(v: unknown): IconId | null {
  return typeof v === 'string' && (ICON_IDS as readonly string[]).includes(v) ? (v as IconId) : null;
}

/** A book's icon from its binding (local / bound to a server / mirror). */
export function bookIconId(b: { server_url?: string | null; mirror?: boolean; readOnly?: boolean } | null | undefined): IconId {
  if (b?.mirror) return 'book.mirror';
  return b?.server_url ? 'book.bound' : 'book';
}

/** Legacy kind names (`markdown`, `kanban`) of lib/note-icons.ts. */
export function legacyIconId(kind: string): IconId {
  if (kind === 'markdown') return 'note';
  if (kind === 'kanban') return 'board';
  return (ICON_IDS as readonly string[]).includes(kind) ? (kind as IconId) : 'note';
}

/** The `icon` overrides of a registry's issue types (SPEC-PROJECTS-V2 §4.2). */
export function typeIcons(reg: { types: readonly { id: string; icon?: string }[] }): ReadonlyMap<string, IconId> {
  const m = new Map<string, IconId>();
  for (const t of reg.types) {
    const i = asIconId(t.icon);
    if (i) m.set(t.id, i);
  }
  return m;
}

/** Core glyphs now; the rest from the lazy chunk. */
export function coreIcon(id: IconId): IconDef | null {
  return ICONS_CORE[id] ?? null;
}
let more: Promise<Partial<Record<IconId, IconDef>>> | null = null;
export function loadMoreIcons(): Promise<Partial<Record<IconId, IconDef>>> {
  return (more ??= import('./icons-more.ts').then((m) => m.ICONS_MORE));
}
