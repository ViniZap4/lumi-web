// Wire for the book files routes (ATTACHMENTS.md v1), over the account
// client's raw request (session header, auth-failure handling). Lazy:
// only the attachments chunks import it.

import { vaultClient, type ApiClient, type BookFile } from '../api.ts';

/** A book-relative file path as a URL path: each segment encoded. */
export function filePathURL(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/');
}

const base = (vaultID: string) => `/api/vaults/${encodeURIComponent(vaultID)}/files`;

export function listFilesWith(c: ApiClient, vaultID: string, prefix = '', signal?: AbortSignal): Promise<BookFile[]> {
  const q = prefix ? `?prefix=${encodeURIComponent(prefix)}` : '';
  return c.request<BookFile[] | { files: BookFile[] } | null>(base(vaultID) + q, { signal }).then((r) => (Array.isArray(r) ? r : (r?.files ?? [])));
}

export function getFileWith(c: ApiClient, vaultID: string, path: string, o: { etag?: string; signal?: AbortSignal } = {}): Promise<Response> {
  return c.raw(`${base(vaultID)}/${filePathURL(path)}`, { headers: o.etag ? { 'If-None-Match': o.etag } : {}, signal: o.signal });
}

export function putFileWith(c: ApiClient, vaultID: string, path: string, body: Blob, o: { create?: boolean; signal?: AbortSignal } = {}): Promise<Response> {
  const headers: Record<string, string> = { 'Content-Type': body.type || 'application/octet-stream' };
  if (o.create) headers['If-None-Match'] = '*';
  return c.raw(`${base(vaultID)}/${filePathURL(path)}`, { method: 'PUT', headers, body, signal: o.signal });
}

export function deleteFileWith(c: ApiClient, vaultID: string, path: string): Promise<Response> {
  return c.raw(`${base(vaultID)}/${filePathURL(path)}`, { method: 'DELETE' });
}

export const listFiles = async (v: string, prefix = '', s?: AbortSignal) => listFilesWith(await vaultClient(v), v, prefix, s);
export const getFile = async (v: string, p: string, o: { etag?: string; signal?: AbortSignal } = {}) => getFileWith(await vaultClient(v), v, p, o);
export const putFile = async (v: string, p: string, b: Blob, o: { create?: boolean; signal?: AbortSignal } = {}) => putFileWith(await vaultClient(v), v, p, b, o);
export const deleteFile = async (v: string, p: string) => deleteFileWith(await vaultClient(v), v, p);
