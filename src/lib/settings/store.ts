// The settings store keyed by registry ids over `lumi.v2.settings` (device
// scope on the web; SPEC-SETTINGS §6, last bullet). S1: the editor, theme
// and zen modules still own their legacy keys (read for the next releases,
// §5.2 rule 5); `syncFromLegacy` mirrors them into this store (migration at
// boot, dual write afterwards). Lazy-loaded: never part of the entry chunk.

import { SETTINGS_REGISTRY } from './registry.gen.ts';
import { emptyFile, hasScope, migrateWeb, resolve, validValue } from './core.ts';
import type { Resolved, SettingRow, SettingsFile, SettingsRegistry } from './types.ts';

export const SETTINGS_KEY = 'lumi.v2.settings';

/** Minimal Storage surface (localStorage or a test double). */
export interface KV {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const ROW_BY_ID = new Map<string, SettingRow>(SETTINGS_REGISTRY.rows.map((r) => [r.id, r]));

export function settingRow(id: string): SettingRow | undefined {
  return ROW_BY_ID.get(id);
}

function defaultKV(): KV | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function isObj(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/** Reads `lumi.v2.settings`; anything unreadable degrades to empty. */
export function loadFile(kv: KV | null = defaultKV()): SettingsFile {
  const f = emptyFile();
  try {
    const raw = kv?.getItem(SETTINGS_KEY);
    if (!raw) return f;
    const j = JSON.parse(raw) as unknown;
    if (!isObj(j)) return f;
    if (typeof j.registry === 'number' && j.registry > 1) f.registry = Math.floor(j.registry);
    if (isObj(j.settings)) f.settings = j.settings;
    if (isObj(j.unknown)) f.unknown = j.unknown;
    if (isObj(j.legacy)) f.legacy = j.legacy;
  } catch {
    // corrupt blob: start empty, legacy keys are still there to migrate
  }
  return f;
}

export function saveFile(f: SettingsFile, kv: KV | null = defaultKV()): void {
  try {
    kv?.setItem(SETTINGS_KEY, JSON.stringify(f));
  } catch {
    // quota / private mode: settings just don't persist
  }
}

const LEGACY_BOXES = Array.from(new Set(SETTINGS_REGISTRY.rows.flatMap((r) => (r.web ? [r.web.split('#')[0]!] : []))));

/**
 * Mirrors the legacy keys into the store. Legacy is still the live source
 * this release, so for every id that has a web legacy key the store value is
 * recomputed from it (a removed or invalid legacy value drops the id);
 * ids without one, unknown ids and `legacy:` copies are kept.
 */
export function syncFromLegacy(kv: KV | null = defaultKV(), reg: SettingsRegistry = SETTINGS_REGISTRY): SettingsFile {
  const file = loadFile(kv);
  const legacy: Record<string, string> = {};
  for (const box of LEGACY_BOXES) {
    let raw: string | null = null;
    try {
      raw = kv?.getItem(box) ?? null;
    } catch {
      raw = null;
    }
    if (raw === null) continue;
    legacy[box] = raw; // lumi.v2.zen '1' maps through the registry's legacy_map
  }
  for (const r of reg.rows) if (r.web) delete file.settings[r.id];
  const { file: next } = migrateWeb(reg, legacy, file, true);
  if (JSON.stringify(next) !== JSON.stringify(loadFile(kv))) saveFile(next, kv);
  return next;
}

/** Current device value of an id (validated), else the registry default. */
export function getSetting(id: string, kv: KV | null = defaultKV()): unknown {
  const row = ROW_BY_ID.get(id);
  if (!row) return undefined;
  return resolve(row, loadFile(kv).settings).value;
}

export function resolveSetting(id: string, layers: { device?: Record<string, unknown>; account?: Record<string, unknown>; book?: Record<string, unknown> } = {}, kv: KV | null = defaultKV()): Resolved | undefined {
  const row = ROW_BY_ID.get(id);
  if (!row) return undefined;
  return resolve(row, layers.device ?? loadFile(kv).settings, layers.account, layers.book);
}

/** Writes one device value; invalid values and unknown ids are rejected (§3.4). */
export function setSetting(id: string, value: unknown, kv: KV | null = defaultKV()): boolean {
  const row = ROW_BY_ID.get(id);
  if (!row || !hasScope(row, 'device') || !validValue(row, value)) return false;
  const f = loadFile(kv);
  f.settings[id] = value;
  saveFile(f, kv);
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('lumi:settings'));
  return true;
}

let queued = false;
/** Coalesced `syncFromLegacy` for the default storage (one run per task). */
export function scheduleSync(): void {
  if (queued) return;
  queued = true;
  queueMicrotask(() => {
    queued = false;
    syncFromLegacy();
  });
}
