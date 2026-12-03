// App routes and the launch rule (SPEC-PARTE2 §2.1, owner decision
// 2026-12-03, HOME.md): a plain launch opens Início, not the last note.
// "Ao abrir o lumi: Última nota aberta" keeps the old behaviour, and a
// deep link (`#/b/<vault>[/n/<note>]`) always opens its target. Pure.

import { parseDeepLink } from '../deeplink.ts';
import type { OnLaunch } from '../editor-settings.ts';

export type { OnLaunch };
export type AppRoute = 'login' | 'vaults' | 'home' | 'vault';

export interface RouteInput {
  authenticated: boolean;
  /** "Gerenciar livros" (the full-screen books manager) is open. */
  pickerOpen: boolean;
  /** Início is shown. */
  homeOpen: boolean;
  /** A book is active on this device. */
  hasActive: boolean;
}

/** No account → sign-in; the books manager when asked for; Início when
 *  asked for or when no book is active; else the active book. */
export function appRoute(s: RouteInput): AppRoute {
  if (!s.authenticated) return 'login';
  if (s.pickerOpen) return 'vaults';
  if (s.homeOpen || !s.hasActive) return 'home';
  return 'vault';
}

/** Whether the app opens on Início: the setting says so and the URL
 *  carries no deep link. */
export function launchesHome(onLaunch: OnLaunch, hash: string): boolean {
  return onLaunch === 'home' && parseDeepLink(hash) == null;
}
