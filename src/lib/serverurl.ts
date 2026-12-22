// Server URL normalisation (SPEC-LIVROS §2.1).
//
// `server_url` = scheme + host in lowercase, no default port, no
// trailing slash, no query/fragment. A base path is allowed
// (`https://x.com/lumi`). Plain `http://` is only accepted for
// localhost, private IPs and `*.local` — and the UI keeps a visible
// warning for it (see `isInsecure`).
//
// The normalised string is half of an account's identity
// (`server_url`, `username`), so every place that builds an account
// key MUST go through `normalizeServerUrl`.

import t from './i18n/catalog/auth.ts';
import { canonicalServerUrl } from './server-url-core.ts';

export { isPrivateHost } from './server-url-core.ts';

export class ServerUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ServerUrlError';
  }
}

/**
 * Normalise user input into a canonical `server_url`. Input without a
 * scheme is treated as https. Throws ServerUrlError with a localized
 * message the form can show verbatim.
 */
export function normalizeServerUrl(input: string): string {
  const r = canonicalServerUrl(input);
  if ('fault' in r) throw new ServerUrlError(t.url[r.fault]);
  return r.url;
}

/** Do both name one server? Never for what is not an address. */
export function sameServer(a: string | null, b: string | null): boolean {
  const [x, y] = [a, b].map((s) => canonicalServerUrl(s ?? ''));
  return 'url' in x && 'url' in y && x.url === y.url;
}

/** True when the server is reached over plain http (UI warning). */
export function isInsecure(serverUrl: string): boolean {
  return serverUrl.startsWith('http://');
}

/** WebSocket base for a normalised server URL (http→ws, https→wss). */
export function wsBase(serverUrl: string): string {
  if (serverUrl.startsWith('https://')) return 'wss://' + serverUrl.slice('https://'.length);
  if (serverUrl.startsWith('http://')) return 'ws://' + serverUrl.slice('http://'.length);
  return serverUrl;
}

/** Short label for UI: host[:port][/path], no scheme. */
export function serverLabel(serverUrl: string): string {
  return serverUrl.replace(/^https?:\/\//, '');
}

/** Origin (scheme://host[:port]) of a normalised server URL. */
export function serverOrigin(serverUrl: string): string {
  try {
    return new URL(serverUrl).origin;
  } catch {
    return serverUrl;
  }
}
