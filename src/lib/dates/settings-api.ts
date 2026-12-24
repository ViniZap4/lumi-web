// Book date settings and calendar feed tokens (SPEC-DATES §5, §6.1):
//   GET/PATCH /api/vaults/:vault/settings   {timezone, daily:{folder, format, template}, templates:{folder}, rules}
//   GET/POST  /api/calendars, DELETE /api/calendars/:id   (lpc_ tokens, sessions only)
// The secret of a new token comes back once; it is never stored here.

import { answered } from '../api.ts';
import type { ApiClient } from '../api.ts';
import type { TaskStatus } from '@lumi/lfm/status';
import type { FolderStyleEntry } from '../kindstyle.ts';

export interface DailySettings {
  folder: string;
  format?: string;
  template?: string;
}

/** A folder rule (SPEC-TEMPLATES §3). */
export interface FolderRuleSetting {
  folder: string;
  template?: string;
  name?: string;
  kind?: 'note' | 'board' | 'canvas' | '';
  promote_target?: boolean;
}

export interface BookSettings {
  timezone: string;
  daily: DailySettings;
  /** The book's task statuses (SPEC-PROJECTS §2.1): the effective list;
   *  PATCH `[]` restores the defaults. */
  task_statuses?: TaskStatus[];
  /** The registry differs from the defaults. */
  task_statuses_custom?: boolean;
  /** SPEC-TEMPLATES §3 (lumi-ops 1.4.0; absent on older servers). */
  templates?: { folder: string };
  rules?: FolderRuleSetting[];
  /** SPEC-QUADRO-VIVO §10.1 `comments.heading` (absent: the default). */
  comments?: { heading?: string };
  /** SPEC-CORES-TIPOS §7.1 `explorer.folders` (absent on older servers). */
  explorer?: { folders?: FolderStyleEntry[] | null };
}

export interface CalendarToken {
  id: string;
  name: string;
  prefix: string;
  books: string[];
  created_at: string;
  last_used_at?: string;
  revoked_at?: string;
}

export interface CreatedCalendar {
  token: string;
  path: string;
  calendar: CalendarToken;
}

export function getBookSettings(c: ApiClient, vaultID: string): Promise<BookSettings> {
  return c.request<BookSettings>(`/api/vaults/${encodeURIComponent(vaultID)}/settings`);
}

export function patchBookSettings(c: ApiClient, vaultID: string, patch: Partial<BookSettings>): Promise<BookSettings> {
  return c.request<BookSettings>(`/api/vaults/${encodeURIComponent(vaultID)}/settings`, { method: 'PATCH', body: patch });
}

export async function listCalendars(c: ApiClient): Promise<CalendarToken[]> {
  const r = await c.request<{ calendars: CalendarToken[] }>('/api/calendars');
  return r?.calendars ?? [];
}

export function createCalendar(c: ApiClient, name: string, books: string[]): Promise<CreatedCalendar> {
  return c.request<CreatedCalendar>('/api/calendars', { method: 'POST', body: { name, books } });
}

export function revokeCalendar(c: ApiClient, id: string): Promise<unknown> {
  return answered((signal) => c.request(`/api/calendars/${encodeURIComponent(id)}`, { method: 'DELETE', signal }));
}

/** The https feed URL and its webcal:// form (Apple / Outlook subscribe). */
export function feedURLs(serverURL: string, path: string): { https: string; webcal: string } {
  const https = serverURL.replace(/\/+$/, '') + path;
  return { https, webcal: https.replace(/^https?:\/\//, 'webcal://') };
}

/** A daily format must hold year, month and day (SPEC-DATES §5). */
export function validDailyFormat(f: string): boolean {
  const bare = f.replace(/\[[^\]]*\]/g, '');
  return /Y{2,4}/.test(bare) && /M/.test(bare) && /D/.test(bare);
}

/** A few IANA zones to suggest (the field accepts any). */
export const ZONES = ['America/Sao_Paulo', 'America/Manaus', 'America/Recife', 'America/Noronha', 'America/Rio_Branco', 'Europe/Lisbon', 'UTC'];
