// The templates family (lumi-spec vectors/templates/cases.json,
// SPEC-TEMPLATES §2, §3) against the TS renderer. Skips without spec/
// (CI checks out web-client alone).

import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TEMPLATES_FOLDER,
  formatMoment,
  matchRule,
  normalizeTemplateSettings,
  renderTemplate,
  ruleFileName,
  templateCandidates,
  templatesFolderOf,
  type FolderRule,
  type TemplateVars,
} from './template-render.ts';

interface Cases {
  format: { name: string; date: string; time: string | null; format: string; expect: string | null }[];
  render: { name: string; template: string; vars: TemplateVars; expect: { text: string; cursor: number | null } }[];
  names: { name: string; pattern: string; vars: TemplateVars; expect: string }[];
  rules: { name: string; rules: FolderRule[]; templates_folder?: string; dir: string; expect: number | null }[];
  candidates: { name: string; arg: string; templates_folder?: string; expect: string[] | null }[];
  settings: { name: string; folder: string; rules: FolderRule[]; expect: { folder: string; rules: FolderRule[] } | null }[];
}

const fromSubmodule = import.meta.glob('/spec/vectors/templates/cases.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const fromUmbrella = import.meta.glob('../../../../spec/vectors/templates/cases.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const file = (Object.values(fromSubmodule)[0] ?? Object.values(fromUmbrella)[0]) as Cases | undefined;

describe.skipIf(!file)('templates vectors (lumi-spec vectors/templates)', () => {
  const c = file!;
  for (const f of c?.format ?? []) {
    it(`format/${f.name}`, () => expect(formatMoment(f.date, f.time ?? '', f.format)).toBe(f.expect));
  }
  for (const r of c?.render ?? []) {
    it(`render/${r.name}`, () => {
      const got = renderTemplate(r.template, r.vars);
      expect(got.text).toBe(r.expect.text);
      expect(got.cursor).toBe(r.expect.cursor ?? -1);
    });
  }
  for (const n of c?.names ?? []) {
    it(`names/${n.name}`, () => expect(ruleFileName(n.pattern, n.vars)).toBe(n.expect));
  }
  for (const r of c?.rules ?? []) {
    it(`rules/${r.name}`, () => {
      const got = matchRule(r.rules, r.dir, r.templates_folder || DEFAULT_TEMPLATES_FOLDER);
      expect(got).toBe(r.expect ?? -1);
    });
  }
  for (const k of c?.candidates ?? []) {
    it(`candidates/${k.name}`, () => {
      let got: string[] | null;
      try {
        got = templateCandidates(k.arg, templatesFolderOf(k.templates_folder));
      } catch {
        got = null;
      }
      expect(got).toEqual(k.expect);
    });
  }
  for (const s of c?.settings ?? []) {
    it(`settings/${s.name}`, () => {
      let got: { folder: string; rules: FolderRule[] } | null;
      try {
        got = normalizeTemplateSettings(s.folder, s.rules ?? []);
      } catch {
        got = null;
      }
      if (s.expect == null) expect(got).toBeNull();
      else expect(got).toEqual({ folder: s.expect.folder, rules: s.expect.rules ?? [] });
    });
  }
});
