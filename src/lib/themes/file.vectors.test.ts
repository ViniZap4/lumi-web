// spec/vectors/themes: reading, resolving and importing theme files gives what
// the reference gives, on every client (SPEC-THEMES §11). Skips without spec/.
import { afterAll, describe, expect, it } from 'vitest';
import { setLocale } from '../i18n/core.svelte.ts';
import en from '../i18n/catalog/themeFile.en.ts';
import { messages as pt } from '../i18n/catalog/themeFile.ts';
import { hexToRgb, inkOf, inkOn, mix, pull, uiInkVars } from '../prose-palette.ts';
import { unpack } from '../themes.ts';
import { HEX, appSlot, parseTheme, slotsOf, writeTheme, type Diag, type ThemeFile } from './file.ts';
import { detect, importTheme } from './import.ts';
import { textOfDiag } from './messages.ts';
import { freeId } from './own.svelte.ts';
import { loadTheme, type Loaded } from './resolve.ts';

interface Expect { file?: unknown; theme?: unknown; errors?: Diag[]; warnings?: Diag[] }
interface Case { name: string; stem?: string; text: string; pad?: number; expect: Expect }
interface ImportCase { name: string; file: string; text: string; expect: { format: string; error?: Diag; themes?: { text: string; from: Record<string, string> }[] } }
type Message = { code: string; en: string; 'pt-BR': string };

const files = {
  ...import.meta.glob('/spec/vectors/themes/*.json', { eager: true, import: 'default' }),
  ...import.meta.glob('../../../../spec/vectors/themes/*.json', { eager: true, import: 'default' }),
} as Record<string, unknown>;
const load = <T>(name: string): T | undefined => Object.entries(files).find(([p]) => p.endsWith('/' + name))?.[1] as T | undefined;
const cases = <T = Case>(name: string): T[] => load<{ cases: T[] }>(`${name}.cases.json`)?.cases ?? [];
const present = Object.keys(files).length > 0;

/** 1 per channel, 0.01 for a ratio, the rest exactly; the first difference. */
function differs(a: unknown, b: unknown, at = ''): string | null {
  if (typeof a === 'string' && typeof b === 'string' && HEX.test(a) && HEX.test(b)) {
    const [x, y] = [hexToRgb(a), hexToRgb(b)];
    return x.every((v, i) => Math.abs(v - y[i]) <= 1) ? null : `${at}: ${a} for ${b}`;
  }
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= 0.0101 ? null : `${at}: ${a} for ${b}`;
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const d = differs((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${at}.${k}`);
      if (d) return d;
    }
    return null;
  }
  return Object.is(a, b) ? null : `${at}: ${JSON.stringify(a)} for ${JSON.stringify(b)}`;
}

const some = <T>(l: T[]): T[] | undefined => (l.length ? l : undefined);
const asFile = (f?: ThemeFile) =>
  f && { id: f.id, name: f.name, author: f.author || undefined, appearance: f.appearance, extends: f.extends, pair: f.pair, slots: f.slots, logo: some(f.logo), strong: Object.keys(f.strong).length ? f.strong : undefined, fill_background: f.fill || undefined, legacy: f.legacy };
/** As the app draws it: the tones through the functions that write the CSS. */
function asTheme({ theme: r, file }: Loaded) {
  if (!r) return undefined;
  const t = unpack(r.id, r.colors);
  const slots = slotsOf(t);
  const tones = Object.fromEntries(
    (['primary', 'secondary', 'accent', 'success', 'warning', 'error', 'info'] as const).map((k) => [
      k === 'error' ? 'danger' : k,
      { icon: t[k], text: pull(t[k], inkOf(t), 4.5, [t.background, t.overlayBg]), soft: mix(t[k], t.background, 0.16), strong: t.strong[k], 'on-strong': inkOn(t.strong[k], t), on: inkOn(t[k], t) },
    ]),
  );
  return { id: r.id, name: r.name, appearance: r.appearance, slots, logo: t.logoColors, 'ink-4': uiInkVars(t)['--ink-4'], tones, fill_background: file?.fill || undefined };
}

describe.skipIf(!present)('theme files (vectors/themes)', () => {
  it('has every family', () => {
    expect([cases('parse'), cases('resolve'), cases('legacy'), cases('import'), cases('detect')].map((c) => c.length > 10)).toEqual([true, true, true, true, true]);
  });
  for (const family of ['parse', 'resolve', 'legacy'] as const)
    describe(family, () => {
      for (const c of cases(family))
        it(c.name, () => {
          const text = c.text + '#'.repeat(Math.max(0, (c.pad ?? 0) - new TextEncoder().encode(c.text).length));
          const parsed = parseTheme(text, c.stem ?? 'case');
          const r = family === 'parse' ? parsed : loadTheme(text, c.stem ?? 'case');
          const got = { ...(family === 'parse' ? { file: asFile(parsed.file) } : { theme: asTheme(r as Loaded) }), errors: some(r.errors), warnings: some(r.warnings) };
          expect(differs(got, c.expect)).toBeNull();
          if (parsed.file && !parsed.file.legacy) expect(asFile(parseTheme(writeTheme(parsed.file), 'other').file)).toEqual(asFile(parsed.file));
        });
    });
  describe('import', () => {
    for (const c of cases<ImportCase>('import'))
      it(c.name, () => {
        const got = importTheme(c.text, c.file);
        expect(got.format ?? '').toBe(c.expect.format);
        expect(got.error).toEqual(c.expect.error);
        expect(got.themes.length).toBe(c.expect.themes?.length ?? 0);
        got.themes.forEach((t, i) => {
          const want = c.expect.themes![i];
          expect(differs(asFile(parseTheme(t.text, 'x').file), asFile(parseTheme(want.text, 'x').file))).toBeNull();
          expect(t.from).toEqual(want.from);
          expect(loadTheme(t.text, 'x').errors).toEqual([]);
        });
      });
  });
  describe('detect', () => {
    for (const c of cases<{ name: string; text: string; expect: string }>('detect')) it(c.name, () => expect(detect(c.text)).toBe(c.expect));
  });
  it('free ids', () => {
    const f = load<{ free_id: { taken: string[]; named: string[]; cases: { id: string; expect: string }[] } }>('choose.cases.json')!.free_id;
    for (const c of f.cases) expect(freeId(c.id, (x) => f.taken.includes(x) || f.named.includes(x))).toBe(c.expect);
  });
  it('every message, in both languages', () => {
    const m = load<Record<'errors' | 'warnings' | 'notices' | 'import', Message[]>>('messages.json')!;
    for (const g of ['errors', 'warnings', 'notices', 'import'] as const) {
      expect(pt[g]).toEqual(Object.fromEntries(m[g].map((x) => [x.code, x['pt-BR']])));
      expect(en[g]).toEqual(Object.fromEntries(m[g].map((x) => [x.code, x.en])));
    }
  });
});

it('a terminal’s bright colour stands in only when it keeps the hue (§9.2)', () => {
  const error = (bright: string) => importTheme(`[colors.primary]\nbackground = "#000000"\nforeground = "#ffffff"\n[colors.normal]\nred = "#300000"\n[colors.bright]\nred = "${bright}"\n`, 'x.toml').themes[0].from.error;
  expect(['#ff2020', '#20ff20', '#bbbbbb'].map(error)).toEqual(['ansi 9', 'ansi 1', 'ansi 1']);
});

describe('the text of a problem', () => {
  afterAll(() => setLocale('pt-BR'));
  it('says the line, or starts without it', async () => {
    const d: Diag = { code: 'bad_id', line: 3, key: 'id', value: '../x' };
    expect(textOfDiag(d, 'errors')).toMatch(/^Linha 3: o id só aceita/);
    expect(textOfDiag({ ...d, line: undefined }, 'errors')).toMatch(/^O id só aceita/);
    expect(textOfDiag({ code: 'text_unreadable', ratio: 1.47 }, 'errors')).toContain('(1,47:1)');
    expect(textOfDiag({ code: 'import_invalid' }, 'errors', 'itermcolors')).toBe('Este arquivo iTerm está danificado ou incompleto.');
    await setLocale('en');
    expect(textOfDiag({ ...d, line: undefined }, 'errors')).toMatch(/^The id takes only/);
    expect(textOfDiag({ code: 'text_unreadable', ratio: 1.47 }, 'errors')).toContain('(1.47:1)');
  });
  it('a long key is cut', () => {
    expect(textOfDiag({ code: 'unknown_key', line: 1, key: 'k'.repeat(5000) }, 'warnings').length).toBeLessThan(200);
  });
  it('a value cannot put its own text in the message', () => {
    expect(textOfDiag({ code: 'bad_color', line: 1, key: 'text', value: '{key} $& <b>' }, 'errors')).toContain('"{key} $& <b>"');
  });
});

it('appSlot names every slot the app has', () => expect(appSlot('text-dim')).toBe('textDim'));
