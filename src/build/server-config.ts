// VITE_LUMI_SERVER_URL + VITE_LUMI_SERVER_LOCKED, checked before a build
// or the dev server starts (LUMI-365). A wrong value stops the build: a
// fixed server nobody can change must never ship broken.

import { canonicalServerUrl, isLoopbackHost } from '../lib/server-url-core.ts';

/** What `VITE_LUMI_SERVER_URL` holds when nobody set it (Dockerfile). */
export const DEFAULT_URL = 'http://localhost:8080';

export interface ServerConfig {
  locked: boolean;
  /** The fixed server's canonical URL; null when nothing is fixed. */
  url: string | null;
}

const WHY: Record<string, string> = {
  invalid: 'it is not a valid URL',
  scheme: 'it must be http(s)',
  credentials: 'it must not carry a user or a password',
  noHost: 'it has no host',
  insecureHttp: 'http:// is only accepted for localhost, private addresses and *.local; use https://',
};

export function serverConfig(env: Record<string, string | undefined>): ServerConfig {
  const flag = env.VITE_LUMI_SERVER_LOCKED ?? 'false';
  if (flag !== 'true' && flag !== 'false') {
    throw new Error(`VITE_LUMI_SERVER_LOCKED must be "true" or "false", got ${JSON.stringify(flag)}.`);
  }
  if (flag === 'false') return { locked: false, url: null };
  const raw = env.VITE_LUMI_SERVER_URL ?? '';
  const need = 'VITE_LUMI_SERVER_LOCKED=true fixes the server, so VITE_LUMI_SERVER_URL must be the address of your lumi server';
  const r = canonicalServerUrl(raw);
  if ('fault' in r) throw new Error(r.fault === 'empty' ? `${need}: it is missing.` : `${need}, got ${JSON.stringify(raw)}: ${WHY[r.fault]}.`);
  if (r.url === DEFAULT_URL) throw new Error(`${need}: it is still the default ${DEFAULT_URL}, which only answers on the machine that runs it.`);
  if (isLoopbackHost(new URL(r.url).hostname)) throw new Error(`${need}, got ${JSON.stringify(raw)}: that address only answers on the machine that runs it.`);
  if (/[?#]/.test(raw)) throw new Error(`${need}, got ${JSON.stringify(raw)}: it must not carry a query (?) or a hash (#).`);
  return { locked: true, url: r.url };
}

/** Vite `define`: literals, so the other mode's code drops out. */
export function serverDefine(c: ServerConfig): Record<string, string> {
  return {
    'import.meta.env.VITE_LUMI_SERVER_LOCKED': JSON.stringify(String(c.locked)),
    ...(c.url ? { 'import.meta.env.VITE_LUMI_SERVER_URL': JSON.stringify(c.url) } : {}),
  };
}
