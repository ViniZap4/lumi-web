// The organization's provider last used on this device, per server: a
// server with several organizations does not name it in public, so the
// person would have to look it up at every sign-in. Written only once a
// sign-in finished; it stays after signing out (that is when it serves) and
// the sign-in view offers to forget it.

const KEY = 'lumi.sso.used:';

export interface UsedProvider {
  id: string;
  display_name: string;
}

export function usedProvider(serverUrl: string): UsedProvider | null {
  try {
    const p = JSON.parse(localStorage.getItem(KEY + serverUrl) ?? 'null') as Partial<UsedProvider> | null;
    return p && typeof p.id === 'string' && p.id && typeof p.display_name === 'string' && p.display_name ? { id: p.id, display_name: p.display_name } : null;
  } catch {
    return null;
  }
}

export function rememberProvider(serverUrl: string, p: UsedProvider): void {
  try {
    localStorage.setItem(KEY + serverUrl, JSON.stringify({ id: p.id, display_name: p.display_name }));
  } catch {
    /* no storage */
  }
}

export function forgetProvider(serverUrl: string): void {
  try {
    localStorage.removeItem(KEY + serverUrl);
  } catch {
    /* no storage */
  }
}
