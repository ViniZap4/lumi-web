// Pure settings model (SPEC-SETTINGS §3.4 validation, §4 precedence, §5.2
// migration). A port of lumi-spec go/settings, held to the shared vectors
// (core.vectors.test.ts). No storage, no DOM: store.ts is the glue.

import type { MigrateDiag, Resolved, SettingRow, SettingScope, SettingsFile, SettingsRegistry } from './types.ts';

export function hasScope(row: SettingRow, s: SettingScope): boolean {
  return row.scopes.includes(s);
}

function validString(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if ((c < 0x20 && c !== 0x0a && c !== 0x09) || c === 0x7f) return false;
  }
  return true;
}

function isScalar(v: unknown): boolean {
  return typeof v === 'boolean' || typeof v === 'number' || typeof v === 'string';
}

/** The §3.4 check: type, enum membership and min/max (step is a UI concern). */
export function validValue(row: SettingRow, v: unknown): boolean {
  switch (row.type) {
    case 'bool':
      return typeof v === 'boolean';
    case 'string':
      return typeof v === 'string' && validString(v);
    case 'int':
    case 'float': {
      if (typeof v !== 'number' || !Number.isFinite(v)) return false;
      if (row.type === 'int' && !Number.isInteger(v)) return false;
      const rg = row.values;
      if (rg && !Array.isArray(rg)) {
        if (typeof rg.min === 'number' && v < rg.min) return false;
        if (typeof rg.max === 'number' && v > rg.max) return false;
      }
      return true;
    }
    case 'enum':
      return Array.isArray(row.values) && (row.values as unknown[]).includes(v);
    case 'list':
      return Array.isArray(v) && v.every((e) => isScalar(e) && (typeof e !== 'string' || validString(e)));
  }
  return false;
}

export function equalValues(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function emptyFile(): SettingsFile {
  return { registry: 1, settings: {}, unknown: {}, legacy: {} };
}

/**
 * §5.2 rules 1, 2 and 4 for the web store: `legacy` holds raw localStorage
 * strings by storage key. `existing` is the current `lumi.v2.settings` or
 * null; `legacyNewer` says the legacy data wins a disagreement. Keys with
 * no registry row are never copied (they may hold credentials).
 */
export function migrateWeb(
  reg: SettingsRegistry,
  legacy: Record<string, string>,
  existing: SettingsFile | null,
  legacyNewer: boolean,
): { file: SettingsFile; diagnostics: MigrateDiag[] } {
  const out = emptyFile();
  if (existing) {
    if (existing.registry > 1) out.registry = existing.registry;
    out.settings = { ...existing.settings };
    out.unknown = { ...existing.unknown };
    out.legacy = { ...existing.legacy };
  }
  const diagnostics: MigrateDiag[] = [];
  const parsed = new Map<string, unknown>();
  const bad = new Set<string>();
  for (const row of reg.rows) {
    if (!row.web || !hasScope(row, 'device')) continue;
    const [box, field] = row.web.split('#', 2) as [string, string | undefined];
    const raw = legacy[box];
    if (raw === undefined || bad.has(box)) continue;
    const lkey = `web/${row.web}`;
    const bkey = `web/${box}`;
    let p: unknown;
    if (parsed.has(box)) p = parsed.get(box);
    else {
      try {
        p = JSON.parse(raw);
      } catch {
        bad.add(box);
        out.legacy[bkey] = raw;
        continue;
      }
      parsed.set(box, p);
    }
    let val: unknown;
    if (field !== undefined) {
      if (!p || typeof p !== 'object' || Array.isArray(p)) {
        bad.add(box);
        out.legacy[bkey] = raw;
        continue;
      }
      const obj = p as Record<string, unknown>;
      if (!Object.prototype.hasOwnProperty.call(obj, field)) continue;
      val = obj[field];
    } else val = p;
    // legacy_map keys are text: a scalar that JSON-parsed to a number or bool
    // (lumi.v2.zen '1') is looked up by its text.
    const mapKey = typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean' ? String(val) : null;
    if (mapKey !== null && row.webMap && Object.prototype.hasOwnProperty.call(row.webMap, mapKey)) val = row.webMap[mapKey];
    if (!validValue(row, val)) {
      out.legacy[lkey] = val;
      continue;
    }
    delete out.legacy[lkey];
    const has = Object.prototype.hasOwnProperty.call(out.settings, row.id);
    if (!has) out.settings[row.id] = val;
    else if (!equalValues(out.settings[row.id], val)) {
      if (legacyNewer) {
        out.settings[row.id] = val;
        diagnostics.push({ id: row.id, winner: 'legacy' });
      } else diagnostics.push({ id: row.id, winner: 'settings' });
    }
  }
  diagnostics.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { file: out, diagnostics };
}

/** §4 precedence for one id: book > account > device > default. */
export function resolve(
  row: SettingRow,
  device: Record<string, unknown>,
  account: Record<string, unknown> = {},
  book: Record<string, unknown> = {},
): Resolved {
  let winner: Resolved | null = null;
  const layers: [SettingScope, Record<string, unknown>][] = [['book', book], ['account', account], ['device', device]];
  for (const [src, m] of layers) {
    if (!Object.prototype.hasOwnProperty.call(m, row.id) || !hasScope(row, src)) continue;
    const v = m[row.id];
    if (!validValue(row, v)) continue;
    if (!winner) {
      winner = { value: v, source: src, overridden: null };
      continue;
    }
    if (!winner.overridden && !equalValues(v, winner.value)) winner.overridden = { source: src, value: v };
  }
  return winner ?? { value: row.default, source: 'default', overridden: null };
}
