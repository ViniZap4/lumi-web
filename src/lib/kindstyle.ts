// Kind styles (SPEC-CORES-TIPOS §3–§8): which kind an item is, the icon
// and tone it shows, issue type and folder overrides, and the icon an
// internal link leads with. Pure and DOM-free; ported to Swift and Go and
// held to spec/vectors/kindstyle by kindstyle.vectors.test.ts. Renders do
// one lookup into the kind index (kind-index.svelte.ts), never a file read.

import { attachmentIcon, ICON_IDS, type IconId } from './icons.ts';
import { validTone } from './tones.ts';

/** The frontmatter subset the kind index keeps (§3.1). */
export interface KindMeta {
  lumi?: string;
  type?: string;
  scope?: string;
  'lumi-view'?: string;
  'kanban-plugin'?: string;
  overview?: boolean | string;
}

export interface KindItem {
  path: string;
  is_dir?: boolean;
  meta?: KindMeta | null;
}

/** An `issue_types[]` entry (SPEC-PROJECTS-V2 §4.2); only id/icon/tone/default matter here. */
export interface IssueTypeEntry {
  id: string;
  name?: string;
  level?: number;
  default?: boolean;
  icon?: string;
  tone?: string;
}

/** An `explorer.folders` entry (§7.1). */
export interface FolderStyleEntry {
  path: string;
  tone?: string;
  icon?: string;
  inherit?: boolean;
}

export interface KindBook {
  /** `templates.folder` (default `Modelos`). */
  templates_folder?: string | null;
  /** `daily.folder` (absent: no daily rule). */
  daily_folder?: string | null;
  /** The effective registry (absent: the default registry). */
  issue_types?: readonly IssueTypeEntry[] | null;
  folders?: readonly FolderStyleEntry[] | null;
  /** Restricted folder prefixes the server shows (SPEC-ENTERPRISE §8.9), as folder paths. */
  restricted?: readonly string[] | null;
}

export interface KindStyle {
  kind: string;
  type?: string;
  icon: IconId;
  tone: string;
  unregistered?: true;
  /** A restricted folder (SPEC-ENTERPRISE §8): the lock, whatever its style. */
  restricted?: true;
}

export interface IconTone {
  icon: IconId;
  tone: string;
  unregistered?: true;
}

export const DEFAULT_TEMPLATES_FOLDER = 'Modelos';
const NOTE_EXTS = new Set(['md', 'markdown', 'mdown', 'txt']);

/** §4: the default tone of each path/frontmatter kind. */
export const KIND_TONE: Readonly<Record<string, string>> = {
  note: 'ink',
  'note.daily': 'info',
  'note.template': 'muted',
  project: 'primary',
  'project.overview': 'accent',
  cycle: 'info',
  release: 'success',
  canvas: 'secondary',
  board: 'warning',
  'view.table': 'ink',
  'view.calendar': 'ink',
  sheet: 'success',
  slides: 'accent',
  folder: 'muted',
  // SPEC-ENTERPRISE §8 (proposed for SPEC-CORES-TIPOS §4): a restricted folder.
  'folder.restricted': 'warning',
  'attachment.image': 'muted',
  'attachment.pdf': 'muted',
  'attachment.audio': 'muted',
  'attachment.video': 'muted',
  'attachment.archive': 'muted',
  'attachment.other': 'muted',
  book: 'ink',
  'book.bound': 'ink',
  'book.mirror': 'ink',
  'link.unresolved': 'muted',
};

/** §5.1: defaults by issue type id (default registry, presets, alias). */
export const ISSUE_TYPE_DEFAULTS: Readonly<Record<string, { icon: IconId; tone: string }>> = {
  epic: { icon: 'issue.epic', tone: 'secondary' },
  feature: { icon: 'issue.feature', tone: 'accent' },
  task: { icon: 'issue.task', tone: 'primary' },
  bug: { icon: 'issue.bug', tone: 'danger' },
  chore: { icon: 'issue.chore', tone: 'muted' },
  hotfix: { icon: 'issue.hotfix', tone: 'danger-strong' },
  test: { icon: 'issue.test', tone: 'info' },
  teste: { icon: 'issue.test', tone: 'info' },
  docs: { icon: 'issue.docs', tone: 'ink' },
};

/** The default registry of SPEC-PROJECTS-V2 §4.2 (ids only matter here). */
export const DEFAULT_ISSUE_TYPES: readonly IssueTypeEntry[] = [
  { id: 'epic', level: 0 },
  { id: 'feature', level: 1 },
  { id: 'task', level: 2, default: true },
  { id: 'bug', level: 2 },
  { id: 'chore', level: 2 },
];

/** §7.2: the closed set of folder icons. */
export const FOLDER_ICONS = ['folder', 'folder.star', 'folder.archive', 'folder.inbox', 'folder.people', 'folder.code', 'folder.media', 'folder.journal'] as const satisfies readonly IconId[];
const FOLDER_ICON_SET = new Set<string>(FOLDER_ICONS);
// Lazy: icons.ts and this module import each other.
let iconSet: Set<string> | null = null;
const knownIcon = (v: string): boolean => (iconSet ??= new Set<string>(ICON_IDS)).has(v);

const nfc = (s: string): string => (s ?? '').normalize('NFC');

function inFolder(path: string, folder: string | null | undefined): boolean {
  const f = nfc(folder ?? '').replace(/^\/+|\/+$/g, '');
  return !!f && path.startsWith(f + '/');
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

/** §5: the style of an issue type against a registry (null: the default one). */
export function issueStyle(type: string | null | undefined, registry?: readonly IssueTypeEntry[] | null): IconTone {
  const reg = registry ?? DEFAULT_ISSUE_TYPES;
  const id = (type ?? '').trim();
  const entry = id ? reg.find((t) => t.id === id) : undefined;
  if (!entry) return { icon: 'issue.unknown', tone: 'muted', unregistered: true };
  const def = ISSUE_TYPE_DEFAULTS[id];
  const icon = entry.icon && knownIcon(entry.icon) ? (entry.icon as IconId) : (def?.icon ?? 'issue.unknown');
  const tone = validTone(entry.tone) ? entry.tone : (def?.tone ?? 'muted');
  return { icon, tone };
}

/** The registry's default type id (`default: true`, else the first). */
export function defaultIssueType(registry?: readonly IssueTypeEntry[] | null): string {
  const reg = registry ?? DEFAULT_ISSUE_TYPES;
  return (reg.find((t) => t.default) ?? reg[0])?.id ?? 'task';
}

/** A folder that is itself a restricted prefix (case-folded, as the server's `prefix_fold`). */
export function isRestricted(path: string, prefixes: readonly string[]): boolean {
  const p = nfc(path).replace(/^\/+|\/+$/g, '').toLowerCase();
  return !!p && prefixes.some((x) => x.toLowerCase() === p);
}

/** §7.3: a folder's effective icon and tone. Invalid entry values are ignored. */
export function folderStyle(path: string, folders?: readonly FolderStyleEntry[] | null): { icon: IconId; tone: string } {
  const p = nfc(path).replace(/^\/+|\/+$/g, '');
  if (!folders?.length) return { icon: 'folder', tone: 'muted' };
  const by = new Map<string, FolderStyleEntry>();
  for (const e of folders) if (e && typeof e.path === 'string') by.set(nfc(e.path), e);
  const own = by.get(p);
  const icon = own?.icon && FOLDER_ICON_SET.has(own.icon) ? (own.icon as IconId) : 'folder';
  if (own && validTone(own.tone)) return { icon, tone: own.tone };
  const segs = p.split('/');
  for (let n = segs.length - 1; n > 0; n--) {
    const e = by.get(segs.slice(0, n).join('/'));
    if (!e || !validTone(e.tone)) continue;
    return { icon, tone: e.inherit === false ? 'muted' : e.tone };
  }
  return { icon, tone: 'muted' };
}

const ext = (path: string): string | null => {
  const last = path.slice(path.lastIndexOf('/') + 1);
  const m = /\.([^./]+)$/.exec(last);
  return m ? m[1].toLowerCase() : null;
};

const kind = (k: string, extra: Partial<KindStyle> = {}): KindStyle => ({ kind: k, icon: k as IconId, tone: KIND_TONE[k] ?? 'ink', ...extra });

/** §3: the kind of an item, first match wins. */
export function kindOf(item: KindItem, book: KindBook = {}): KindStyle {
  const path = nfc(item.path ?? '').replace(/^\/+/, '');
  if (item.is_dir) {
    // The lock wins over a folder style: it is the server's access state.
    if (book.restricted?.length && isRestricted(path, book.restricted)) return { kind: 'folder.restricted', icon: 'folder.lock', tone: KIND_TONE['folder.restricted'], restricted: true };
    return { kind: 'folder', ...folderStyle(path, book.folders) };
  }
  const e = ext(path);
  if (e && !NOTE_EXTS.has(e) && e !== 'canvas') {
    const k = attachmentIcon(path);
    return kind(k);
  }
  if (e === 'canvas') return kind('canvas');
  if (inFolder(path, book.templates_folder ?? DEFAULT_TEMPLATES_FOLDER)) return kind('note.template');
  const m = item.meta ?? null;
  if (m) {
    const issue = (type: string): KindStyle => {
      const id = type.trim() || defaultIssueType(book.issue_types);
      const s = issueStyle(id, book.issue_types);
      return { kind: 'issue', type: id, icon: s.icon, tone: s.tone, ...(s.unregistered ? { unregistered: true as const } : {}) };
    };
    switch (str(m.lumi)) {
      case 'project':
        return kind(str(m.scope) === 'all' || m.overview === true || m.overview === 'true' ? 'project.overview' : 'project');
      case 'issue':
        return issue(str(m.type));
      case 'cycle':
      case 'sprint':
        return kind('cycle');
      case 'release':
      case 'milestone':
        return kind('release');
      case 'sheet':
        return kind('sheet');
      case 'slides':
        return kind('slides');
      case 'epic':
        return issue('epic');
    }
    if (str(m['lumi-view']) === 'table') return kind('view.table');
    const kp = m['kanban-plugin'] as unknown;
    if (kp != null && kp !== false && String(kp).trim() !== '') return kind('board');
  }
  if (inFolder(path, book.daily_folder)) return kind('note.daily');
  return kind('note');
}

const META_KEYS = ['lumi', 'type', 'scope', 'lumi-view', 'kanban-plugin'] as const;
const enc = new TextEncoder();

/** The kind-index subset of a frontmatter (§3.1): string values ≤ 64
 *  bytes, plus the legacy `overview` flag. Null when nothing is set. */
export function kindMeta(fm: Record<string, unknown> | null | undefined): KindMeta | null {
  if (!fm || typeof fm !== 'object') return null;
  const out: KindMeta = {};
  let any = false;
  for (const k of META_KEYS) {
    const v = fm[k];
    if (typeof v === 'string' && enc.encode(v).length <= 64) {
      out[k] = v;
      any = true;
    } else if (k === 'kanban-plugin' && (typeof v === 'boolean' || typeof v === 'number') && v) {
      out[k] = String(v);
      any = true;
    }
  }
  if (fm.overview === true) {
    out.overview = true;
    any = true;
  }
  return any ? out : null;
}

// ---- folder styles: validation and the move rewrite (§7.1, §7.4) -----------

const FOLDER_KEYS = new Set(['path', 'tone', 'icon', 'inherit']);

/** `ValidateFolderStyles` on write: the whole list, first error wins. */
export function validateFolderStyles(list: unknown): { ok: true } | { ok: false; error: string } {
  const bad = (error: string) => ({ ok: false as const, error });
  if (!Array.isArray(list)) return bad('not a list');
  if (list.length > 500) return bad('too many entries');
  if (enc.encode(JSON.stringify(list)).length > 64 * 1024) return bad('too large');
  const seen = new Set<string>();
  for (const raw of list) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return bad('entry is not an object');
    const e = raw as Record<string, unknown>;
    for (const k of Object.keys(e)) if (!FOLDER_KEYS.has(k)) return bad('unknown key');
    const p = e.path;
    if (typeof p !== 'string' || !p || enc.encode(p).length > 512) return bad('invalid path');
    if (/[\\\u0000-\u001f\u007f]/.test(p)) return bad('backslash or control character');
    if (p.startsWith('/') || p.endsWith('/')) return bad('leading or trailing slash');
    const segs = p.split('/');
    if (segs.some((s) => s === '' || s === '.' || s === '..')) return bad('empty, . or .. segment');
    if (p.normalize('NFC') !== p) return bad('path not NFC');
    if (segs[0] === '.lumi') return bad('.lumi is reserved');
    if (seen.has(p)) return bad('duplicate path');
    seen.add(p);
    if ('tone' in e && !validTone(e.tone)) return bad('invalid tone');
    if ('icon' in e && !(typeof e.icon === 'string' && FOLDER_ICON_SET.has(e.icon))) return bad('invalid icon');
    if ('inherit' in e && typeof e.inherit !== 'boolean') return bad('inherit is a boolean');
    if (!('tone' in e) && !('icon' in e)) return bad('needs tone or icon');
  }
  return { ok: true };
}

/** A folder move (`to`) or delete (`to: null`) applied to the entries. */
export function rewriteFolderStyles(list: readonly FolderStyleEntry[], from: string, to: string | null): FolderStyleEntry[] {
  const out: FolderStyleEntry[] = [];
  for (const e of list) {
    if (e.path === from || e.path.startsWith(from + '/')) {
      if (to == null) continue;
      out.push({ ...e, path: to + e.path.slice(from.length) });
    } else out.push(e);
  }
  return out;
}

// ---- internal link icons (§8) -------------------------------------------------

/** A link as the renderer sees it. */
export interface LinkRef {
  t: 'link' | 'wikilink';
  href?: string;
  target?: string;
  heading?: string;
  embed?: boolean;
  in_code?: boolean;
  image_only?: boolean;
}

/** Where the link resolved (null: unresolved). */
export interface LinkResolution {
  path: string;
  ambiguous?: boolean;
  /** false: the kind index has no meta for the target yet. */
  kind_known?: boolean;
}

export interface LinkIconSettings {
  link_kind_icons?: boolean;
  kind_tones?: boolean;
}

/** `tone: 'link'` = the link colour. */
export interface LinkIcon {
  icon: IconId;
  tone: string;
  style: 'normal' | 'ambiguous' | 'unresolved';
  dash?: true;
}

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;

/** Links that can carry a kind icon at all (§8.1), before resolving. */
export function linkEligible(link: LinkRef, s: LinkIconSettings = {}): boolean {
  if (s.link_kind_icons === false || link.embed || link.in_code || link.image_only) return false;
  if (link.t === 'link') {
    const h = (link.href ?? '').trim().replace(/^<|>$/g, '');
    return !!h && !h.startsWith('#') && !h.startsWith('//') && !SCHEME.test(h);
  }
  return !!(link.target ?? '').trim();
}

/** §8.2: the icon a link leads with (null: none). `styleOf` is the kind
 *  index lookup of a resolved path. */
export function linkIcon(link: LinkRef, from: string, resolution: LinkResolution | null, styleOf: (r: LinkResolution) => KindStyle, s: LinkIconSettings = {}): LinkIcon | null {
  if (!linkEligible(link, s)) return null;
  if (!resolution) return { icon: 'link.note', tone: 'muted', style: 'unresolved' };
  if (nfc(resolution.path) === nfc(from)) return null;
  const style = resolution.ambiguous ? 'ambiguous' : 'normal';
  if (resolution.kind_known === false) return { icon: 'note', tone: 'link', style };
  const k = styleOf(resolution);
  const tone = s.kind_tones === false || k.tone === 'ink' ? 'link' : k.tone;
  return { icon: k.icon, tone, style, ...(k.unregistered ? { dash: true as const } : {}) };
}

// ---- note icon (icons.ts used to hold it; kept here so the shell's icon
// module never pulls the kind rules in) ---------------------------------------

export interface IconNoteInput {
  path?: string | null;
  kind?: string | null;
  frontmatter?: Record<string, unknown> | null;
}

export interface IconBookOpts {
  dailyFolder?: string | null;
  /** `templates.folder` (default `Modelos`). */
  templatesFolder?: string | null;
  /** The book's effective `issue_types` (default registry when absent). */
  issueTypes?: readonly { id: string; icon?: string; tone?: string; default?: boolean }[] | null;
}

/** The icon id of a note or file: the kind of SPEC-CORES-TIPOS §3
 *  (attachments, canvas, templates folder first, then frontmatter, then
 *  the daily folder). */
export function noteIconId(n: IconNoteInput | null | undefined, o: IconBookOpts = {}): IconId {
  const path = n?.path ?? '';
  if (n?.kind === 'canvas' && !/\.canvas$/i.test(path)) return 'canvas';
  return kindOf({ path, meta: kindMeta(n?.frontmatter ?? null) }, { daily_folder: o.dailyFolder, templates_folder: o.templatesFolder, issue_types: o.issueTypes }).icon;
}
