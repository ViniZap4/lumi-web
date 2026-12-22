// Attachments store (lazy chunk): the book's file list, authenticated
// downloads turned into blob: URLs (LRU, revoked on eviction) and
// uploads with name de-duplication. Contract: ATTACHMENTS.md v1.

import type { BookFile } from '../api.ts';
import { listFiles, getFile, putFile } from './files-api.ts';
import { resolveLinkPath, resolveMarkdownHref } from '../link-resolve.ts';
import { fmt } from '../i18n/core.svelte.ts';
import te from '../i18n/catalog/editor.ts';
import { takeStale, takeStalePaths, filesChanged } from './host.ts';

export interface FilesApi {
  listFiles(vaultID: string): Promise<BookFile[]>;
  getFile(vaultID: string, path: string): Promise<Response>;
  putFile(vaultID: string, path: string, body: Blob, o: { create?: boolean }): Promise<Response>;
}

export interface BlobUrls {
  create(b: Blob): string;
  revoke(url: string): void;
}

const defaultApi: FilesApi = {
  listFiles: (v) => listFiles(v),
  getFile: (v, p) => getFile(v, p),
  putFile: (v, p, b, o) => putFile(v, p, b, o),
};

const defaultUrls: BlobUrls = {
  create: (b) => URL.createObjectURL(b),
  revoke: (u) => URL.revokeObjectURL(u),
};

/** Why a file could not be loaded or stored. */
export class FileError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

/** pt-BR reason for a failed upload / download status. */
export function fileErrorText(status: number): string {
  switch (status) {
    case 0: return te.files.err.offline;
    case 400: return te.files.err.badName;
    case 401: return te.files.err.session;
    case 403: return te.files.err.forbidden;
    case 404: return te.files.err.notFound;
    case 413: return fmt(te.files.err.tooLarge, { mb: 25 });
    case 415: return te.files.err.badType;
    case 507: return te.files.err.noSpace;
    default: return status >= 500 ? te.files.err.server : fmt(te.files.err.status, { status });
  }
}

/** The reason of a failed upload, from the error body when it says more
 *  (`file_too_large` + `max_bytes`, `mirror_read_only`). */
export async function uploadErrorText(res: Response): Promise<string> {
  type ErrBody = { error?: string; max_bytes?: number };
  const body = (await res.json().catch(() => null)) as ErrBody | null;
  if (res.status === 413 && typeof body?.max_bytes === 'number' && body.max_bytes > 0) {
    return fmt(te.files.err.tooLarge, { mb: Math.floor(body.max_bytes / (1024 * 1024)) });
  }
  if (res.status === 403 && body?.error === 'mirror_read_only') return te.files.err.readOnly;
  return fileErrorText(res.status);
}

const LIST_TTL_MS = 60_000;
const RETRY_MS = 15_000;
const MAX_ENTRIES = 80;
const MAX_BYTES = 160 * 1024 * 1024;

interface Entry {
  url: string;
  size: number;
}

export class FileStore {
  private lists = new Map<string, { at: number; ttl: number; files: Promise<BookFile[]> }>();
  /** Recent download failures: no retry storm on every re-render. */
  private failed = new Map<string, { until: number; err: FileError }>();
  /** LRU: Map iteration order is insertion order; a hit re-inserts. */
  private blobs = new Map<string, Entry>();
  private inflight = new Map<string, Promise<string>>();
  private bytes = 0;

  constructor(
    private readonly api: FilesApi = defaultApi,
    private readonly urls: BlobUrls = defaultUrls,
    private readonly now: () => number = Date.now,
  ) {}

  /** The book's files (cached; refetched after `filesChanged` or the TTL). */
  files(vaultID: string): Promise<BookFile[]> {
    const cur = this.lists.get(vaultID);
    const stale = takeStale(vaultID);
    if (stale) this.failed.clear();
    const paths = takeStalePaths(vaultID);
    if (paths) this.dropPaths(vaultID, paths);
    if (cur && !stale && this.now() - cur.at < cur.ttl) return cur.files;
    const entry = { at: this.now(), ttl: LIST_TTL_MS, files: null as unknown as Promise<BookFile[]> };
    entry.files = this.api.listFiles(vaultID).catch((e) => {
      // A failed list is retried after a short pause, not on every render.
      entry.at = this.now();
      entry.ttl = RETRY_MS;
      throw e;
    });
    this.lists.set(vaultID, entry);
    return entry.files;
  }

  /** The file `target` names from the note at `notePath` (relative, book
   *  root, unique file name; percent-decoded), or null. */
  async resolve(vaultID: string, notePath: string, target: string): Promise<BookFile | null> {
    const list = await this.files(vaultID);
    // In a markdown destination a `|` is part of the name.
    const exact = target.includes('|') ? resolveMarkdownHref(list, notePath, target, { exts: [] }) : null;
    return exact ?? resolveLinkPath(list, notePath, target, { exts: [] });
  }

  /** A blob: URL for the file (cached by vault, path and sha256). */
  url(vaultID: string, file: BookFile): Promise<string> {
    const key = `${vaultID}\u0000${file.path}\u0000${file.sha256 ?? file.updated_at ?? ''}`;
    const hit = this.blobs.get(key);
    if (hit) {
      this.blobs.delete(key);
      this.blobs.set(key, hit);
      return Promise.resolve(hit.url);
    }
    let p = this.inflight.get(key);
    if (p) return p;
    const f = this.failed.get(key);
    if (f && f.until > this.now()) return Promise.reject(f.err);
    p = (async () => {
      const fail = (status: number) => {
        const err = new FileError(status, fileErrorText(status));
        this.failed.set(key, { until: this.now() + RETRY_MS, err });
        return err;
      };
      let res: Response;
      try {
        res = await this.api.getFile(vaultID, file.path);
      } catch {
        throw fail(0);
      }
      if (!res.ok) throw fail(res.status);
      this.failed.delete(key);
      const blob = await res.blob();
      // The server's exact type (allowlist); keep it on the blob so the
      // browser's viewer (PDF, media) knows what it opens.
      const typed = blob.type || !file.mime ? blob : new Blob([blob], { type: file.mime });
      const url = this.urls.create(typed);
      this.put(key, { url, size: typed.size });
      return url;
    })().finally(() => this.inflight.delete(key));
    this.inflight.set(key, p);
    return p;
  }

  private put(key: string, e: Entry): void {
    this.blobs.set(key, e);
    this.bytes += e.size;
    while (this.blobs.size > MAX_ENTRIES || (this.bytes > MAX_BYTES && this.blobs.size > 1)) {
      const [k, old] = this.blobs.entries().next().value as [string, Entry];
      this.blobs.delete(k);
      this.bytes -= old.size;
      this.urls.revoke(old.url);
    }
  }

  /** Revoke the cached blobs of `paths` (put again or deleted). */
  dropPaths(vaultID: string, paths: ReadonlySet<string>): void {
    for (const [k, e] of this.blobs) {
      const [v, p] = k.split('\u0000');
      if (v !== vaultID || !paths.has(p.normalize('NFC'))) continue;
      this.blobs.delete(k);
      this.bytes -= e.size;
      this.urls.revoke(e.url);
    }
  }

  /** Revoke every URL (sign-out, leaving the book). */
  clear(vaultID?: string): void {
    for (const [k, e] of this.blobs) {
      if (vaultID && !k.startsWith(vaultID + '\u0000')) continue;
      this.blobs.delete(k);
      this.bytes -= e.size;
      this.urls.revoke(e.url);
    }
    if (vaultID) this.lists.delete(vaultID);
    else this.lists.clear();
  }

  /** Cached entries (tests). */
  get size(): number {
    return this.blobs.size;
  }

  /**
   * Upload `body` as `dir/name` without clobbering: `If-None-Match: *`,
   * and on 412 retry `name 2`, `name 3`, … Returns the stored path.
   */
  async upload(vaultID: string, name: string, body: Blob, dir = ATTACH_DIR): Promise<string> {
    const clean = safeFileName(name);
    for (let n = 1; n <= MAX_DEDUPE; n++) {
      const path = (dir ? dir + '/' : '') + withSuffix(clean, n);
      let res: Response;
      try {
        res = await this.api.putFile(vaultID, path, body, { create: true });
      } catch {
        throw new FileError(0, fileErrorText(0));
      }
      if (res.status === 412) continue;
      if (!res.ok) throw new FileError(res.status, await uploadErrorText(res));
      filesChanged(vaultID);
      try {
        const j = (await res.json()) as { path?: string };
        if (j && typeof j.path === 'string' && j.path) return j.path;
      } catch {
        // an empty / non-JSON body: the path we sent
      }
      return path;
    }
    throw new FileError(412, te.files.err.namesTaken);
  }
}

export const ATTACH_DIR = 'attachments';
const MAX_DEDUPE = 50;

/** `foto.png` → `foto 2.png` (n ≥ 2); n = 1 is the name itself. */
export function withSuffix(name: string, n: number): string {
  if (n <= 1) return name;
  const dot = name.lastIndexOf('.');
  return dot > 0 ? `${name.slice(0, dot)} ${n}${name.slice(dot)}` : `${name} ${n}`;
}

/** A file name safe as one path segment (path rules: no `/`, `\`, `.`,
 *  `..`, control characters, nothing under `.lumi/`). */
export function safeFileName(name: string): string {
  // `[ ] | # ^` would end or split a link in the forms others write, and
  // the editor cannot show one to a name with `<` or `>`; a backtick
  // starts code.
  let s = (name ?? '').normalize('NFC').replace(/[\u0000-\u001f\u007f/\\[\]|#^<>`]/g, ' ').replace(/\s+/g, ' ').trim();
  s = s.replace(/^\.+/, '').trim();
  return s || 'arquivo';
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Pasted clipboard image name: `colado-YYYYMMDD-HHMMSS.png` (local clock). */
export function pastedName(mime: string, d: Date = new Date()): string {
  const ext = MIME_EXT[mime.toLowerCase()] ?? 'png';
  return `colado-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.${ext}`;
}

const MIME_EXT: Record<string, string> = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/avif': 'avif',
  'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov',
  'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/x-wav': 'wav',
  'application/pdf': 'pdf',
};

/** Extensions the server accepts (ATTACHMENTS.md allowlist). */
export const ALLOWED_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'mp4', 'webm', 'mov', 'mp3', 'm4a', 'ogg', 'wav', 'pdf']);

/** The extension a file would be stored with ('' when it has none). */
export function extOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

/** Give an extension-less name the one its type implies. */
export function nameFor(file: { name: string; type: string }): string {
  const n = file.name?.trim();
  if (n && extOf(n)) return n;
  const ext = MIME_EXT[(file.type || '').toLowerCase()];
  return ext ? `${n || 'arquivo'}.${ext}` : n || 'arquivo';
}

let shared: FileStore | null = null;

/** The app's store. */
export function fileStore(): FileStore {
  return (shared ??= new FileStore());
}
