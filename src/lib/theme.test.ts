// @vitest-environment jsdom
//
// The theme in use: what is stored, what is drawn before the catalogue is
// loaded, and what reaches the page (SPEC-THEMES §5, §6, §8).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { unpack } from './themes.ts';
import { DEFAULT_PAIR, REV } from './themes/defaults.gen.ts';
import { BUILTINS, findBuiltin } from './themes/catalogue.ts';
import { contrast } from './prose-palette.ts';

const KEY = 'lumi.v2.theme';
const CACHE = 'lumi.v2.theme-cache';
const css = (name: string) => document.documentElement.style.getPropertyValue(name);
const stored = () => JSON.parse(localStorage.getItem(KEY) ?? 'null');
const { dark: { id: DARK }, light: { id: LIGHT } } = DEFAULT_PAIR;
const by = (id: string) => findBuiltin(id)!;

/** A new start of the app: the module state is fresh, the storage stays. */
async function start() {
  vi.resetModules();
  document.documentElement.removeAttribute('style');
  delete document.documentElement.dataset.theme;
  const { theme } = await import('./theme.svelte.ts');
  return { theme, wait: theme.init() };
}

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.doUnmock('./themes/catalogue.ts');
  vi.unstubAllGlobals();
});

describe('storage: only what the person chose', () => {
  it('a start stores nothing, and draws the default pair', async () => {
    const { theme, wait } = await start();
    expect(wait).toBeUndefined();
    expect(theme.settings).toEqual({ mode: 'auto', darkName: DARK, lightName: LIGHT });
    expect(theme.active.id).toBe(LIGHT); // jsdom has no dark preference
    expect(localStorage.length).toBe(0);
  });
  it('the mode alone never writes a theme', async () => {
    const { theme } = await start();
    theme.setMode('dark');
    expect(stored()).toEqual({ mode: 'dark' });
    expect(theme.active.id).toBe(DARK);
  });
  it('choosing the default is a choice, and is stored', async () => {
    const { theme } = await start();
    theme.choose('dark', by(DARK));
    expect(stored()).toEqual({ darkName: DARK });
  });
  it('one half does not write the other', async () => {
    const { theme } = await start();
    theme.choose('light', by('alucard'));
    expect(stored()).toEqual({ lightName: 'alucard' });
    expect(theme.active.id).toBe('alucard');
  });
});

describe('the start: no other theme shows first', () => {
  it('a theme this device has not kept is awaited, and nothing is drawn before it', async () => {
    localStorage.setItem(KEY, JSON.stringify({ mode: 'dark', darkName: 'dracula', lightName: 'alucard' }));
    const { theme, wait } = await start();
    expect(wait).toBeInstanceOf(Promise);
    expect(css('--color-background')).toBe('');
    await wait;
    expect(theme.active.id).toBe('dracula');
    expect(stored()).toEqual({ mode: 'dark', darkName: 'dracula', lightName: 'alucard' });
  });
  it('the next start draws it at once', async () => {
    localStorage.setItem(KEY, JSON.stringify({ mode: 'dark', darkName: 'dracula', lightName: 'alucard' }));
    await (await start()).wait;
    const { theme, wait } = await start();
    expect(wait).toBeUndefined();
    expect(theme.active.id).toBe('dracula');
    expect(css('--color-background')).toBe(theme.active.background);
  });
  it('the half that is not on screen does not hold the start', async () => {
    localStorage.setItem(KEY, JSON.stringify({ mode: 'light', darkName: 'nord' }));
    const { theme, wait } = await start();
    expect(wait).toBeUndefined();
    expect(theme.active.id).toBe(LIGHT);
    await vi.waitFor(() => expect(JSON.parse(localStorage.getItem(CACHE)!).themes).toHaveProperty('nord'));
  });
  it('colours kept by another version are read again', async () => {
    localStorage.setItem(KEY, JSON.stringify({ mode: 'dark', darkName: 'nord' }));
    localStorage.setItem(CACHE, JSON.stringify({ rev: 'old', themes: { nord: 'f'.repeat(168) } }));
    const { theme, wait } = await start();
    await wait;
    expect(theme.active).toEqual(unpack('nord', by('nord').colors));
    expect(JSON.parse(localStorage.getItem(CACHE)!).rev).toBe(REV);
  });
  it('without the catalogue the default is drawn, and the choice stays', async () => {
    localStorage.setItem(KEY, JSON.stringify({ mode: 'dark', darkName: 'nord' }));
    vi.doMock('./themes/catalogue.ts', () => {
      throw new Error('offline');
    });
    const { theme, wait } = await start();
    await wait;
    expect(theme.active.id).toBe(DARK);
    expect(theme.missing('dark')).toBeNull(); // not known to be missing
    expect(stored().darkName).toBe('nord');
    expect(localStorage.getItem(CACHE)).toBeNull();
  });
});

describe('a request for the catalogue that never ends', () => {
  it('holds the start for 1.5 s, then draws the default; the theme arrives later', async () => {
    localStorage.setItem(KEY, JSON.stringify({ mode: 'dark', darkName: 'dracula' }));
    let arrive = () => {};
    const real = await import('./themes/catalogue.ts');
    vi.doMock('./themes/catalogue.ts', () => new Promise((r) => (arrive = () => r({ ...real }))));
    vi.useFakeTimers();
    try {
      const { theme, wait } = await start();
      let mounted = false;
      const done = (wait as Promise<void>).then(() => (mounted = true));
      await vi.advanceTimersByTimeAsync(1400);
      expect(mounted).toBe(false);
      expect(css('--color-background')).toBe('');
      await vi.advanceTimersByTimeAsync(200);
      await done;
      expect(theme.active.id).toBe(DARK);
      expect(css('--color-background')).toBe(theme.active.background);
      expect(theme.missing('dark')).toBeNull();
      vi.useRealTimers();
      await vi.waitFor(() => {
        arrive();
        expect(theme.active.id).toBe('dracula');
      });
      expect(stored()).toEqual({ mode: 'dark', darkName: 'dracula' });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('two tabs', () => {
  const other = (v: unknown) => localStorage.setItem(KEY, typeof v === 'string' ? v : JSON.stringify(v));
  const tell = (key: string | null = KEY) => window.dispatchEvent(new StorageEvent('storage', { key }));
  let store: Awaited<ReturnType<typeof start>>['theme'];
  afterEach(() => store.destroy());

  it('a pick here keeps what the other tab picked', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
    store = (await start()).theme;
    other({ mode: 'dark', lightName: 'alucard' });
    store.choose('dark', by('nord')); // no storage event yet
    expect(stored()).toEqual({ mode: 'dark', lightName: 'alucard', darkName: 'nord' });
  });
  it('only what is valid is taken from the storage', async () => {
    store = (await start()).theme;
    other({ mode: 'neon', lightName: 7, extra: '<b>' });
    store.choose('dark', by('nord'));
    expect(stored()).toEqual({ darkName: 'nord' });
  });
  it('a pick or a reset there shows here', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
    store = (await start()).theme;
    other({ mode: 'dark', darkName: 'dracula' });
    tell('lumi.v2.other');
    expect(store.active.id).toBe(DARK);
    tell();
    await vi.waitFor(() => expect(store.active.id).toBe('dracula'));
    localStorage.clear();
    tell(null);
    expect(store.active.id).toBe(DARK);
    expect(localStorage.getItem(KEY)).toBeNull();
  });
  it('with the storage full the pick applies to this tab, and stays through a later change', async () => {
    store = (await start()).theme;
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    store.choose('light', by('alucard'));
    expect(store.active.id).toBe('alucard');
    set.mockRestore();
    store.setMode('light');
    expect(stored()).toEqual({ lightName: 'alucard', mode: 'light' });
  });
});

describe('ids', () => {
  it('the 12 ids people already have keep working', async () => {
    const old = ['tokyo-night', 'tokyo-day', 'catppuccin-mocha', 'catppuccin-latte', 'dracula', 'lgbt-dark', 'lgbt-light', 'trans-dark', 'trans-light', 'transfem', 'transmasc', 'obsidian'];
    for (const id of old) {
      const t = by(id);
      localStorage.clear();
      localStorage.setItem(KEY, JSON.stringify({ mode: t.dark ? 'dark' : 'light', [t.dark ? 'darkName' : 'lightName']: id }));
      const { theme, wait } = await start();
      await wait;
      expect(theme.active.id).toBe(id);
      expect(theme.missing(t.dark ? 'dark' : 'light')).toBeNull();
    }
  });
  it.each(['dark', 'light'] as const)('an unknown id draws the %s default, says so and stays stored', async (slot) => {
    localStorage.setItem(KEY, JSON.stringify({ mode: slot, [slot + 'Name']: 'serra' }));
    for (let n = 0; n < 2; n++) {
      const { theme, wait } = await start();
      expect(wait instanceof Promise).toBe(n === 0); // the second start knows
      await wait;
      expect(theme.active.id).toBe(DEFAULT_PAIR[slot].id);
      expect(theme.missing(slot)).toBe('serra');
      expect(stored()[slot + 'Name']).toBe('serra');
    }
  });
  it('a theme of the other appearance is used as named', async () => {
    localStorage.setItem(KEY, JSON.stringify({ mode: 'light', lightName: 'nord' }));
    const { theme, wait } = await start();
    await wait;
    expect(theme.active.id).toBe('nord');
    expect(document.documentElement.dataset.theme).toBe('dark');
  });
});

describe('security: what is in the storage is not trusted', () => {
  it('only colours reach a style', async () => {
    const bad = ['url(https://x.example/a)', 'f'.repeat(167) + ';', 'f'.repeat(169), 'F'.repeat(168), '\n' + 'f'.repeat(168), 'f'.repeat(168) + '\n', 7, { length: 168 }];
    for (const colors of bad) {
      localStorage.setItem(KEY, JSON.stringify({ mode: 'dark', darkName: 'nord' }));
      localStorage.setItem(CACHE, JSON.stringify({ rev: REV, themes: { nord: colors } }));
      const { theme, wait } = await start();
      expect(wait).toBeInstanceOf(Promise);
      await wait;
      expect(theme.active.background).toBe(unpack('nord', by('nord').colors).background);
      theme.choose('dark', { id: 'x', colors: colors as string });
      expect(theme.settings.darkName).toBe('nord');
    }
  });
  it('ids that are names of the language, and broken storage, are a missing theme or nothing', async () => {
    for (const id of ['__proto__', 'constructor', 'toString']) {
      localStorage.setItem(KEY, `{"mode":"dark","darkName":"${id}"}`);
      const { theme, wait } = await start();
      await wait;
      expect(theme.active.id).toBe(DARK);
      expect(theme.missing('dark')).toBe(id);
    }
    for (const raw of ['{', '3', 'null', '[]', '{"mode":1,"darkName":{},"lightName":""}']) {
      localStorage.setItem(KEY, raw);
      localStorage.setItem(CACHE, raw);
      const { theme, wait } = await start();
      expect(wait).toBeUndefined();
      expect(theme.settings).toEqual({ mode: 'auto', darkName: DARK, lightName: LIGHT });
    }
  });
});

describe('what reaches the page, for every theme', () => {
  it('its slots, and tones and their inks that can be read', async () => {
    const { theme } = await start();
    for (const b of BUILTINS) {
      const slot = b.dark ? 'dark' : 'light';
      theme.setMode(slot);
      theme.choose(slot, b);
      const t = theme.active;
      for (const k of ['background', 'overlay-bg', 'selected-bg', 'text', 'text-dim', 'muted', 'border', 'separator']) expect(css('--color-' + k), `${b.id} ${k}`).toBe(t[k.replace(/-./g, (m) => m[1].toUpperCase()) as 'muted']);
      expect(t.isDark, b.id).toBe(b.dark);
      expect(css('color-scheme')).toBe(slot);
      for (const s of ['primary', 'secondary', 'accent', 'success', 'warning', 'error', 'info']) for (const on of [t.background, t.overlayBg]) expect(contrast(css('--color-' + s), on), `${b.id} ${s}`).toBeGreaterThanOrEqual(4.5);
      for (const s of ['primary', 'secondary', 'accent', 'success', 'warning', 'danger', 'info']) {
        const fill = css(`--tone-${s}-strong`);
        expect(contrast(css(`--tone-${s}-strong-ink`), fill), `${b.id} on ${s}-strong`).toBeGreaterThanOrEqual(4.5);
        for (const on of [t.background, t.overlayBg, t.selectedBg]) expect(contrast(css(`--tone-${s}-strong-icon`), on), `${b.id} ${s}-strong as an icon`).toBeGreaterThanOrEqual(3);
      }
      for (let n = 1; n <= 6; n++) for (const on of [t.background, t.overlayBg, t.selectedBg]) {
        expect(contrast(css(`--palette-${n}`), on), `${b.id} tone ${n}`).toBeGreaterThanOrEqual(3);
        expect(contrast(css(`--palette-${n}-text`), on), `${b.id} tone ${n} as text`).toBeGreaterThanOrEqual(4.5);
      }
      expect(contrast(css('--ink-4'), t.background), `${b.id} ink-4`).toBeGreaterThanOrEqual(2.2);
    }
  });
});

describe('before the first paint (public/theme-start.js)', () => {
  const run = async () => {
    const fs = (await import(/* @vite-ignore */ 'node:' + 'fs')) as { readFileSync(p: string, enc: string): string };
    const proc = (globalThis as unknown as { process: { cwd(): string } }).process;
    document.documentElement.removeAttribute('style');
    new Function('matchMedia', fs.readFileSync(`${proc.cwd()}/public/theme-start.js`, 'utf8'))(() => ({ matches: false }));
    return css('--color-background');
  };
  it('paints the page of the theme in use, and only a colour', async () => {
    expect(await run()).toBe('#' + DEFAULT_PAIR.light.colors.slice(0, 6));
    localStorage.setItem(KEY, JSON.stringify({ mode: 'dark', darkName: 'dracula' }));
    expect(await run()).toBe('#' + DEFAULT_PAIR.dark.colors.slice(0, 6)); // not kept yet
    await (await start()).wait;
    expect(await run()).toBe('#' + by('dracula').colors.slice(0, 6));
    for (const bad of ['url(x)', ['f'.repeat(168)], { length: 168 }]) {
      localStorage.setItem(CACHE, JSON.stringify({ rev: REV, themes: { dracula: bad } }));
      expect(await run()).toBe('#' + DEFAULT_PAIR.dark.colors.slice(0, 6));
    }
    // An id is text: a list with one becomes that text as a key, and is not it.
    localStorage.setItem('lumi.v2.theme-file.serra', JSON.stringify({ resolved: { colors: 'f'.repeat(168) } }));
    localStorage.setItem(KEY, JSON.stringify({ mode: 'dark', darkName: 'serra' }));
    expect(await run()).toBe('#ffffff');
    for (const bad of [['serra'], { toString: 1 }, 7, true, null]) {
      localStorage.setItem(KEY, JSON.stringify({ mode: 'dark', darkName: bad }));
      expect(await run()).toBe('#' + DEFAULT_PAIR.dark.colors.slice(0, 6));
    }
    localStorage.setItem(KEY, '{');
    expect(await run()).toBe('#' + DEFAULT_PAIR.light.colors.slice(0, 6));
  });
});
