// spec/vectors/themes: the values every client must reach for the built-in
// themes, and which theme a setting gives. Skips when spec/ is absent.
import { describe, expect, it } from 'vitest';
import { hexToRgb, inkOf, inkOn, mix, pull, uiInkVars } from '../prose-palette.ts';
import { unpack, type ThemeSlot } from '../themes.ts';
import { BUILTINS, findBuiltin, textOf, themeFamilies } from './catalogue.ts';
import { DEFAULT_PAIR } from './defaults.gen.ts';
import { SETTINGS_REGISTRY } from '../settings/registry.gen.ts';
import { setLocale } from '../i18n/core.svelte.ts';

interface Tone { icon: string; text: string; soft: string; strong?: string; 'on-strong'?: string; on: string }
interface Choose { cases: { name: string; files: unknown; slot: ThemeSlot; id: string; expect: { choice: { id: string; from: string; missing?: string } } }[] }
const files = {
  ...import.meta.glob('/spec/vectors/themes/{builtin,choose.cases}.json', { eager: true, import: 'default' }),
  ...import.meta.glob('../../../../spec/vectors/themes/{builtin,choose.cases}.json', { eager: true, import: 'default' }),
} as Record<string, unknown>;
const load = <T>(name: string): T | undefined => Object.entries(files).find(([p]) => p.endsWith('/' + name))?.[1] as T | undefined;
const builtin = load<{ themes: { id: string; 'ink-4': string; tones: Record<string, Tone> }[] }>('builtin.json');
const choose = load<Choose>('choose.cases.json');
const near = (a: string, b: string, what: string) => {
  const [x, y] = [hexToRgb(a), hexToRgb(b)];
  expect(Math.max(...x.map((v, i) => Math.abs(v - y[i]))), `${what}: ${a} for ${b}`).toBeLessThanOrEqual(1);
};

describe.skipIf(!builtin)('built-in themes (vectors/themes/builtin.json)', () => {
  it('has every theme', () => expect(BUILTINS.map((t) => t.id)).toEqual(builtin!.themes.map((t) => t.id)));
  it('ink-4 and every tone', () => {
    for (const v of builtin!.themes) {
      const t = unpack(v.id, findBuiltin(v.id)!.colors);
      near(uiInkVars(t)['--ink-4'], v['ink-4'], `${v.id} ink-4`);
      for (const slot of ['primary', 'secondary', 'accent', 'success', 'warning', 'error', 'info'] as const) {
        const name = slot === 'error' ? 'danger' : slot;
        const want = v.tones[name];
        near(t[slot], want.icon, `${v.id} ${name} icon`);
        near(pull(t[slot], inkOf(t), 4.5, [t.background, t.overlayBg]), want.text, `${v.id} ${name} text`);
        near(mix(t[slot], t.background, 0.16), want.soft, `${v.id} ${name} soft`);
        near(t.strong[slot], want.strong!, `${v.id} ${name} strong`);
        near(inkOn(t.strong[slot], t), want['on-strong']!, `${v.id} on ${name}-strong`);
        near(inkOn(t[slot], t), want.on, `${v.id} on ${name}`);
      }
    }
  });
});

describe.skipIf(!choose)('which theme is used (vectors/themes/choose.cases.json), without files', () => {
  for (const c of choose?.cases.filter((x) => !x.files) ?? [])
    it(c.name, () => {
      const id = c.id || DEFAULT_PAIR[c.slot].id;
      const asked = findBuiltin(c.id);
      if (asked) expect(asked.id).toBe(c.expect.choice.id);
      // The cases have the pair of version 5 of the registry.
      else if (SETTINGS_REGISTRY.version >= 5) expect(DEFAULT_PAIR[c.slot].id).toBe(c.expect.choice.id);
      expect(findBuiltin(id) ? undefined : id).toBe(c.expect.choice.missing);
    });
});

describe('the default pair', () => {
  // SPEC-THEMES §8.0: whoever never chose gets the registry's defaults. The
  // catalogue's pair arrives with version 5 of the registry.
  it('is the one of the settings registry', () => {
    const at = (id: string) => SETTINGS_REGISTRY.rows.find((r) => r.id === id)!.default;
    expect([at('appearance.theme-dark'), at('appearance.theme-light')]).toEqual([DEFAULT_PAIR.dark.id, DEFAULT_PAIR.light.id]);
    for (const t of Object.values(DEFAULT_PAIR)) expect(findBuiltin(t.id)?.colors).toBe(t.colors);
  });
});

describe('the list', () => {
  const ids = (q: string, slot: ThemeSlot = 'dark') => themeFamilies(slot, q).flatMap((f) => f.themes.map((t) => t.id));
  it('shows every theme once, by family, in the catalogue order', () => {
    expect([...ids(''), ...ids('', 'light')].sort()).toEqual(BUILTINS.map((t) => t.id).sort());
    expect(themeFamilies('dark').map((f) => f.id)).toEqual(['lumi', 'access', 'pride', 'classic']);
  });
  it('finds a theme by either name, id, search word or family, without case or accents', () => {
    for (const q of ['Lumi Noite', 'LUMI NIGHT', 'lumi-noite', 'padrao']) expect(ids(q), q).toContain('lumi-noite');
    expect(ids('crepusculo')).toContain('lumi-crepusculo');
    expect(ids('orgulho')).toEqual(ids('pride'));
    expect(ids('orgulho').length).toBeGreaterThan(5);
    expect(ids('nothing at all')).toEqual([]);
  });
  it('names are in the language of the app', async () => {
    const t = findBuiltin('lumi-noite')!;
    expect(textOf(t.name)).toBe('Lumi Noite');
    await setLocale('en');
    expect(textOf(t.name)).toBe('Lumi Night');
    await setLocale('pt-BR');
  });
});
