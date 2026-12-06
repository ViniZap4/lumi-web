// S2 screen conformance (SPEC-SETTINGS §7.1, §7.8) over lumi-spec
// vectors/settings/{search,deeplink}.cases.json, plus the meta drift check
// (registry.meta.gen.ts equals spec/settings/registry.yaml).
// Skips when spec/ is absent (CI checks out web-client alone).

import { describe, expect, it } from 'vitest';
import { build, renderMeta } from '../../../scripts/gen-settings-registry.mjs';
import { SETTINGS_REGISTRY } from './registry.gen.ts';
import { SETTINGS_META } from './registry.meta.gen.ts';
import { buildUI, resolveLink, search, type Lang, type Link, type Platform } from './ui.ts';

interface SearchCase { name: string; query: string; lang: Lang; platform?: Platform; expect: string[] }
interface LinkCase { name: string; input: string; platform?: Platform; expect: Link }

const first = (...gs: Record<string, unknown>[]) => Object.values(gs.find((g) => Object.keys(g).length) ?? {})[0];
const sdoc = first(
  import.meta.glob('/spec/vectors/settings/search.cases.json', { eager: true, import: 'default' }),
  import.meta.glob('../../../../spec/vectors/settings/search.cases.json', { eager: true, import: 'default' }),
) as { cases: SearchCase[] } | undefined;
const ldoc = first(
  import.meta.glob('/spec/vectors/settings/deeplink.cases.json', { eager: true, import: 'default' }),
  import.meta.glob('../../../../spec/vectors/settings/deeplink.cases.json', { eager: true, import: 'default' }),
) as { cases: LinkCase[] } | undefined;
const yaml = first(
  import.meta.glob('/spec/settings/registry.yaml', { eager: true, query: '?raw', import: 'default' }),
  import.meta.glob('../../../../spec/settings/registry.yaml', { eager: true, query: '?raw', import: 'default' }),
) as string | undefined;

const reg = buildUI(SETTINGS_REGISTRY.rows, SETTINGS_META);

describe('settings screen registry', () => {
  it('every registry row has a label and help in both languages', () => {
    // hidden rows (feature gates, `hidden: true` in the spec) are not part of the screen registry
    const shown = new Set(reg.rows.map((r) => r.id));
    expect(SETTINGS_REGISTRY.rows.filter((r) => !shown.has(r.id)).map((r) => r.id)).toEqual(['appearance.reading.enabled']);
    for (const r of reg.rows) {
      expect(r.label['pt-BR'], r.id).toBeTruthy();
      expect(r.label.en, r.id).toBeTruthy();
      expect(r.help['pt-BR'], r.id).toBeTruthy();
      expect(r.help.en, r.id).toBeTruthy();
    }
  });
});

describe.skipIf(!yaml)('settings meta drift (lumi-spec settings/registry.yaml)', () => {
  it('registry.meta.gen.ts equals the spec', () => {
    const meta = (build(yaml as string) as unknown as { meta: unknown }).meta;
    expect(SETTINGS_META).toEqual(meta);
    expect(renderMeta(build(yaml as string))).toContain('SETTINGS_META');
  });
});

describe.skipIf(!sdoc)('settings search vectors (§7.1)', () => {
  for (const c of sdoc?.cases ?? []) it(c.name, () => expect(search(reg, c.query, c.lang, c.platform ?? '')).toEqual(c.expect));
});

describe.skipIf(!ldoc)('settings deep link vectors (§7.8)', () => {
  for (const c of ldoc?.cases ?? []) {
    it(c.name, () => {
      const got = resolveLink(reg, c.input, c.platform ?? '');
      expect(got).toEqual({ ...c.expect });
    });
  }
});
