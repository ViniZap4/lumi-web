// Kind style conformance (SPEC-CORES-TIPOS §13) over the shared vectors in
// lumi-spec `vectors/kindstyle` (the spec/ submodule, or the umbrella's
// spec/ when this repo sits inside it). Every case of every file runs.
//
// CI checks out web-client alone, without spec/: the suites then skip, and
// their bodies must not touch the missing files.

import { describe, expect, it } from 'vitest';
import { folderStyle, issueStyle, kindOf, linkIcon, rewriteFolderStyles, validateFolderStyles, ISSUE_TYPE_DEFAULTS, KIND_TONE, FOLDER_ICONS, type FolderStyleEntry, type IssueTypeEntry, type KindBook, type KindItem, type LinkRef, type LinkResolution } from './kindstyle.ts';
import { ALL_TONES, TONE_RE, TONE_WEB_VAR, toneVar, validTone } from './tones.ts';
import { ICON_IDS } from './icons.ts';

type Json = Record<string, unknown>;
const load = (name: string): Json | undefined => {
  const a = import.meta.glob('/spec/vectors/kindstyle/*.json', { eager: true, import: 'default' }) as Record<string, Json>;
  const b = import.meta.glob('../../../spec/vectors/kindstyle/*.json', { eager: true, import: 'default' }) as Record<string, Json>;
  const pick = Object.keys(a).length ? a : b;
  const k = Object.keys(pick).find((p) => p.endsWith('/' + name));
  return k ? pick[k] : undefined;
};

const tones = load('tones.json') as { grammar: string; tones: { tone: string; web: string }[]; validate: { v: string; ok: boolean }[]; strong: { applies_to: string[] }; palette: { tokens: string[] } } | undefined;
const kindsDoc = load('kinds.json') as { kinds: { kind: string; icon: string; tone: string }[]; issue_types: { id: string; icon: string; tone: string }[]; new_icons: { id: string }[]; folder_icons: { id: string }[] } | undefined;
const resolve = load('resolve.cases.json') as { cases: { name: string; item: KindItem; book: KindBook; expect: Json }[] } | undefined;
const tone = load('tone.cases.json') as {
  issue: { name: string; type: string; registry: IssueTypeEntry[] | null; expect: Json }[];
  folder: { name: string; path: string; folders: FolderStyleEntry[]; expect: Json }[];
  validate_folders: { name: string; folders: unknown; ok: boolean }[];
  rewrite: { name: string; folders: FolderStyleEntry[]; from: string; to: string | null; expect: FolderStyleEntry[] }[];
} | undefined;
const links = load('linkicon.cases.json') as {
  book: KindBook & { files: { path: string; is_dir?: boolean; meta?: KindItem['meta'] }[] };
  cases: { name: string; from: string; link: LinkRef; resolution: LinkResolution | null; settings?: { link_kind_icons?: boolean; kind_tones?: boolean }; expect: Json | null }[];
} | undefined;

describe.skipIf(!tones)('kindstyle vectors: tones.json', () => {
  it('the grammar is the vectors\' grammar', () => {
    expect(TONE_RE.source).toBe(tones!.grammar);
  });
  it('validates every token', () => {
    for (const c of tones!.validate) expect(validTone(c.v), JSON.stringify(c.v)).toBe(c.ok);
  });
  it('maps every base tone to its web var', () => {
    expect(Object.keys(TONE_WEB_VAR).sort()).toEqual(tones!.tones.map((t) => t.tone).sort());
    for (const t of tones!.tones) {
      expect(TONE_WEB_VAR[t.tone]).toBe(t.web);
      expect(toneVar(t.tone)).toBe(`var(${t.web})`);
    }
  });
  it('lists every valid tone once (strong, palette)', () => {
    const want = [...tones!.tones.map((t) => t.tone), ...tones!.strong.applies_to.map((t) => `${t}-strong`), ...tones!.palette.tokens];
    expect([...ALL_TONES].sort()).toEqual(want.sort());
    for (const t of want) expect(toneVar(t), t).toMatch(/^var\(--/);
    expect(toneVar('#ff0000')).toBeNull();
  });
});

describe.skipIf(!kindsDoc)('kindstyle vectors: kinds.json', () => {
  it('has the same kind → tone table', () => {
    for (const k of kindsDoc!.kinds) {
      if (k.kind === 'link.unresolved') continue;
      expect(KIND_TONE[k.kind], k.kind).toBe(k.tone);
      expect(ICON_IDS as readonly string[], k.icon).toContain(k.icon);
    }
  });
  it('has the issue type defaults, presets and alias', () => {
    for (const t of kindsDoc!.issue_types) expect(ISSUE_TYPE_DEFAULTS[t.id], t.id).toEqual({ icon: t.icon, tone: t.tone });
  });
  it('knows the new issue icons and the folder icons', () => {
    for (const i of [...kindsDoc!.new_icons, ...kindsDoc!.folder_icons]) expect(ICON_IDS as readonly string[], i.id).toContain(i.id);
    expect([...FOLDER_ICONS]).toEqual(kindsDoc!.folder_icons.map((f) => f.id));
  });
});

describe.skipIf(!resolve)('kindstyle vectors: resolve.cases.json (kindOf)', () => {
  for (const c of resolve?.cases ?? []) {
    it(c.name, () => {
      expect(kindOf(c.item, c.book)).toEqual(c.expect);
    });
  }
});

describe.skipIf(!tone)('kindstyle vectors: tone.cases.json', () => {
  for (const c of tone?.issue ?? []) it(`issue: ${c.name}`, () => expect(issueStyle(c.type, c.registry)).toEqual(c.expect));
  for (const c of tone?.folder ?? []) it(`folder: ${c.name}`, () => expect(folderStyle(c.path, c.folders)).toEqual(c.expect));
  for (const c of tone?.validate_folders ?? []) it(`validate: ${c.name}`, () => expect(validateFolderStyles(c.folders).ok).toBe(c.ok));
  for (const c of tone?.rewrite ?? []) it(`rewrite: ${c.name}`, () => expect(rewriteFolderStyles(c.folders, c.from, c.to)).toEqual(c.expect));
});

describe.skipIf(!links)('kindstyle vectors: linkicon.cases.json', () => {
  const files = new Map((links?.book.files ?? []).map((f) => [f.path, f]));
  const styleOf = (r: LinkResolution) => {
    const f = files.get(r.path);
    return kindOf({ path: r.path, is_dir: f?.is_dir, meta: f?.meta }, links!.book);
  };
  for (const c of links?.cases ?? []) {
    it(c.name, () => {
      expect(linkIcon(c.link, c.from, c.resolution, styleOf, c.settings ?? {})).toEqual(c.expect);
    });
  }
});
