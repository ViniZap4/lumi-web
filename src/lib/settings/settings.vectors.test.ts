// Settings conformance (SPEC-SETTINGS §10) over lumi-spec vectors/settings:
// the web-localstorage migrate cases and the precedence cases, plus the
// registry drift check (registry.gen.ts equals spec/settings/registry.yaml).
// Skips when spec/ is absent (CI checks out web-client alone).

import { describe, expect, it } from 'vitest';
import { build } from '../../../scripts/gen-settings-registry.mjs';
import { migrateWeb, resolve } from './core.ts';
import { SETTINGS_REGISTRY } from './registry.gen.ts';
import type { SettingsFile } from './types.ts';

interface MigrateCase {
  name: string;
  store: string;
  legacy: Record<string, string>;
  existing: Partial<SettingsFile> | null;
  legacy_newer?: boolean;
  expect: { settings: unknown; unknown: unknown; legacy: unknown; diagnostics: unknown };
}
interface PrecCase {
  name: string;
  id: string;
  device?: unknown;
  account?: unknown;
  book?: unknown;
  expect: unknown;
}

const g = (a: Record<string, unknown>, b: Record<string, unknown>) => {
  const v = Object.values(a)[0] ?? Object.values(b)[0];
  return v as { cases: unknown[] } | string | undefined;
};
const mig = g(
  import.meta.glob('/spec/vectors/settings/migrate.cases.json', { eager: true, import: 'default' }),
  import.meta.glob('../../../../spec/vectors/settings/migrate.cases.json', { eager: true, import: 'default' }),
) as { cases: MigrateCase[] } | undefined;
const prec = g(
  import.meta.glob('/spec/vectors/settings/precedence.cases.json', { eager: true, import: 'default' }),
  import.meta.glob('../../../../spec/vectors/settings/precedence.cases.json', { eager: true, import: 'default' }),
) as { cases: PrecCase[] } | undefined;
const yaml = g(
  import.meta.glob('/spec/settings/registry.yaml', { eager: true, query: '?raw', import: 'default' }),
  import.meta.glob('../../../../spec/settings/registry.yaml', { eager: true, query: '?raw', import: 'default' }),
) as string | undefined;

const rowOf = (id: string) => SETTINGS_REGISTRY.rows.find((r) => r.id === id)!;
const layer = (id: string, v: unknown) => (v === undefined ? {} : { [id]: v });

describe.skipIf(!yaml)('settings registry drift (lumi-spec settings/registry.yaml)', () => {
  it('registry.gen.ts equals the spec registry', () => {
    expect(JSON.parse(JSON.stringify(SETTINGS_REGISTRY))).toEqual(build(yaml as string));
  });
});

describe.skipIf(!mig)('settings migrate vectors (web-localstorage)', () => {
  const cases = (mig?.cases ?? []).filter((c) => c.store === 'web-localstorage');
  it('has web cases', () => expect(cases.length).toBeGreaterThan(5));
  for (const c of cases) {
    it(c.name, () => {
      const existing: SettingsFile | null = c.existing
        ? { registry: c.existing.registry ?? 1, settings: c.existing.settings ?? {}, unknown: c.existing.unknown ?? {}, legacy: c.existing.legacy ?? {} }
        : null;
      const { file, diagnostics } = migrateWeb(SETTINGS_REGISTRY, c.legacy, existing, c.legacy_newer === true);
      expect({ settings: file.settings, unknown: file.unknown, legacy: file.legacy, diagnostics }).toEqual(c.expect);
    });
  }
});

describe.skipIf(!prec)('settings precedence vectors', () => {
  for (const c of prec?.cases ?? []) {
    it(c.name, () => {
      expect(resolve(rowOf(c.id), layer(c.id, c.device) as Record<string, unknown>, layer(c.id, c.account) as Record<string, unknown>, layer(c.id, c.book) as Record<string, unknown>)).toEqual(c.expect);
    });
  }
});
