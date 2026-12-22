// The pure half of server URL normalisation (SPEC-LIVROS §2.1): no copy
// and no runes, so the build config (src/build/server-config.ts) and the
// fixed-server lock (fixed-server.ts) share the app's one rule.

export type ServerUrlFault = 'empty' | 'invalid' | 'scheme' | 'credentials' | 'noHost' | 'insecureHttp';

const bare = (hostname: string): string => hostname.toLowerCase().replace(/^\[|\]$/g, '');

/** Only answers on the machine it runs on. */
export function isLoopbackHost(hostname: string): boolean {
  const h = bare(hostname);
  return h === 'localhost' || h.endsWith('.localhost') || h === '::1' || /^127(\.\d{1,3}){3}$/.test(h);
}

/** True for hosts where plain http is tolerated (§2.1). */
export function isPrivateHost(hostname: string): boolean {
  const h = bare(hostname);
  if (isLoopbackHost(h)) return true;
  if (h.endsWith('.local')) return true;
  // IPv6 unique-local (fc00::/7) and link-local (fe80::/10).
  if (/^f[cd][0-9a-f]{2}:/.test(h) || /^fe[89ab][0-9a-f]:/.test(h)) return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  if (a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT / Tailscale
  if (a === 169 && b === 254) return true;
  return false;
}

/** The canonical `server_url` of user input, or what is wrong with it.
 *  Input without a scheme is treated as https. */
export function canonicalServerUrl(input: string): { url: string } | { fault: ServerUrlFault } {
  let raw = (input ?? '').trim();
  if (!raw) return { fault: 'empty' };
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) raw = 'https://' + raw;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return { fault: 'invalid' };
  }
  const scheme = u.protocol.toLowerCase();
  if (scheme !== 'https:' && scheme !== 'http:') return { fault: 'scheme' };
  if (u.username || u.password) return { fault: 'credentials' };
  if (!u.hostname) return { fault: 'noHost' };
  if (scheme === 'http:' && !isPrivateHost(u.hostname)) return { fault: 'insecureHttp' };
  // URL already lowercases scheme/host and drops default ports.
  return { url: `${scheme}//${u.host.toLowerCase()}${u.pathname.replace(/\/+$/, '')}` };
}
