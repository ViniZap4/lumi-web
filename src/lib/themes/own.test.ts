// @vitest-environment jsdom
//
// Themes by file in this browser (SPEC-THEMES §8, §10): what is kept, what a
// hostile file or a tampered entry can do, and what the next start draws.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ThemeSlot } from '../themes.ts';
import { DEFAULT_PAIR, REV } from './defaults.gen.ts';
import { findBuiltin } from './catalogue.ts';

const KEY = 'lumi.v2.theme';
const FILE = 'lumi.v2.theme-file.';
const css = (name: string) => document.documentElement.style.getPropertyValue(name);
const entry = (id: string) => JSON.parse(localStorage.getItem(FILE + id) ?? 'null');
const text = (id: string, more = 'background: "#101820"') => `lumi-theme: 1\nid: ${id}\nname: ${id}\ncolors:\n  ${more}\n  text: "#f0f0f0"\n  primary: "#ff7a6b"\n`;
/** jsdom's File has no arrayBuffer. */
function file(name: string, body: string | Uint8Array): File {
  const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : body;
  return Object.assign(new File([bytes as BlobPart], name), { arrayBuffer: async () => bytes.slice().buffer as ArrayBuffer });
}

/** A new start of the app: the modules are fresh, the storage stays. */
async function start(wait = true) {
  vi.resetModules();
  document.documentElement.removeAttribute('style');
  const { theme } = await import('../theme.svelte.ts');
  const loaded = theme.init();
  if (wait) await loaded;
  const own = await import('./own.svelte.ts');
  stops.push(() => theme.destroy());
  return { theme, loaded, ...own };
}
const stops: (() => void)[] = [];
const read = async (m: Awaited<ReturnType<typeof start>>, name: string, body: string | Uint8Array) => (await m.readThemeFile(file(name, body)))[0];
const tell = (key: string | null) => window.dispatchEvent(new StorageEvent('storage', { key }));

beforeEach(() => localStorage.clear());
afterEach(() => {
  stops.splice(0).forEach((f) => f());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('adding', () => {
  it('keeps the text as it came, and does not change the theme in use', async () => {
    const m = await start();
    const before = m.theme.active;
    const t = m.ownThemes.add(await read(m, 'serra.yaml', text('serra')))!;
    expect(t).toMatchObject({ id: 'serra', saved: true });
    expect(entry('serra')).toEqual({ v: 1, src: text('serra'), resolved: { colors: t.theme!.colors }, derive: 2, rev: REV });
    expect(m.theme.active).toEqual(before);
    expect(localStorage.getItem(KEY)).toBeNull();
  });
  it('never replaces by itself: neither a built-in nor their own; replacing their own is asked for', async () => {
    const m = await start();
    const add = async (id: string, bg: string, replace = false) => m.ownThemes.add(await read(m, 'x.yaml', text(id, `background: "${bg}"`)), replace)!.id;
    expect(await add('dracula', '#101820')).toBe('dracula-2');
    expect(await add('serra', '#101820')).toBe('serra');
    expect(await add('serra', '#201018')).toBe('serra-2');
    expect(entry('serra').src).toContain('#101820');
    expect(await add('serra', '#102010', true)).toBe('serra');
    expect(entry('serra').src).toContain('#102010');
    expect(m.ownThemes.list.map((t) => t.id)).toEqual(['dracula-2', 'serra', 'serra-2']);
  });
  it('at most 50', async () => {
    const m = await start();
    const c = await read(m, 'x.yaml', text('x'));
    for (let i = 0; i < 50; i++) expect(m.ownThemes.add(c)).not.toBeNull();
    expect(m.ownThemes.add(c)).toBeNull();
    expect(m.ownThemes.add(c, true)?.id).toBe('x');
    expect(m.ownThemes.list.length).toBe(50);
  });
  it('without room it applies to this tab, says so, and the next start knows nothing of it', async () => {
    const m = await start();
    const c = await read(m, 'serra.yaml', text('serra'));
    const real = localStorage.setItem.bind(localStorage);
    vi.spyOn(localStorage, 'setItem').mockImplementation((k, v) => {
      if (k.startsWith(FILE)) throw new DOMException('full', 'QuotaExceededError');
      real(k, v);
    });
    const t = m.ownThemes.add(c)!;
    expect(t.saved).toBe(false);
    m.theme.setMode('dark');
    m.theme.choose('dark', m.ownThemes.choices[0]);
    expect(m.theme.active.id).toBe('serra');
    m.ownThemes.load();
    expect(m.ownThemes.list.map((x) => x.id)).toEqual(['serra']);
    const next = await start();
    expect(next.theme.active.id).toBe(DEFAULT_PAIR.dark.id);
    expect(next.theme.missing('dark')).toBe('serra');
  });
  it('replacing without room changes nothing: the old one stays, here and on the next start', async () => {
    const m = await start();
    m.ownThemes.add(await read(m, 'serra.yaml', text('serra')));
    m.theme.setMode('dark');
    m.theme.choose('dark', m.ownThemes.choices[0]);
    const other = await read(m, 'serra.yaml', text('serra', 'background: "#201018"'));
    const was = localStorage.getItem(FILE + 'serra');
    const full = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(m.ownThemes.add(other, true)).toBeNull();
    full.mockRestore();
    expect(localStorage.getItem(FILE + 'serra')).toBe(was);
    expect(m.ownThemes.list).toMatchObject([{ id: 'serra', src: text('serra'), saved: true }]);
    expect(m.theme.active.background).toBe('#101820');
    expect((await start()).theme.active.background).toBe('#101820');
  });
  it('sees what another tab kept a moment ago, before any event tells', async () => {
    const m = await start();
    m.ownThemes.load();
    const kept = (id: string, bg: string) => localStorage.setItem(FILE + id, JSON.stringify({ v: 1, src: text(id, `background: "${bg}"`) }));
    kept('serra', '#201018');
    expect(m.ownThemes.add(await read(m, 'serra.yaml', text('serra')))?.id).toBe('serra-2');
    expect(entry('serra').src).toContain('#201018');
    // One removed there is not there to be replaced.
    localStorage.removeItem(FILE + 'serra');
    kept('serra-2', '#201018');
    expect(m.ownThemes.add(await read(m, 'serra.yaml', text('serra')), true)?.id).toBe('serra');
    // Removed here, and its id taken there before the undo.
    const x = m.ownThemes.list.find((t) => t.id === 'serra')!;
    m.ownThemes.remove('serra');
    kept('serra', '#102010');
    expect(m.ownThemes.restore(x)?.id).toBe('serra-3');
    expect(entry('serra').src).toContain('#102010');
  });
  it('adding never switches a theme on: an id that a setting names is taken', async () => {
    localStorage.setItem(KEY, JSON.stringify({ mode: 'dark', darkName: 'sumida', lightName: 'outra' }));
    const m = await start();
    const add = async (id: string) => m.ownThemes.add(await read(m, 'x.yaml', text(id)))!.id;
    expect(await add('sumida')).toBe('sumida-2');
    expect(await add('outra')).toBe('outra-2'); // the half that is not on screen too
    expect(m.theme.active.id).toBe(DEFAULT_PAIR.dark.id);
    expect(m.theme.missing('dark')).toBe('sumida');
    // Named by another tab a moment ago.
    localStorage.setItem(KEY, JSON.stringify({ mode: 'dark', darkName: 'nova' }));
    expect(await add('nova')).toBe('nova-2');
  });
  it('a name that is there twice is shown with its id, also when it only looks the same', async () => {
    const m = await start();
    const add = async (id: string, name: string) => m.ownThemes.add(await read(m, 'x.yaml', text(id).replace(`name: ${id}`, `name: "${name}"`)))!.id;
    await add('a', 'Serra');
    expect(m.ownThemes.label('a')).toBe('Serra');
    await add('b', 'serra\u2060');
    await add('c', 'Dracula');
    expect(['a', 'b', 'c'].map((x) => m.ownThemes.label(x))).toEqual(['Serra (a)', 'serra\u2060 (b)', 'Dracula (c)']);
    expect(m.ownThemes.choices.map((t) => t.name.en)).toContain('Serra (a)');
  });
  it('the undo of a removal brings back the same theme', async () => {
    const m = await start();
    m.ownThemes.add(await read(m, 'serra.yaml', text('serra')));
    m.theme.setMode('dark');
    m.theme.choose('dark', m.ownThemes.choices[0]);
    m.ownThemes.remove('serra');
    await vi.waitFor(() => expect(m.theme.active.id).toBe(DEFAULT_PAIR.dark.id));
    expect(m.theme.missing('dark')).toBe('serra');
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({ mode: 'dark', darkName: 'serra' }); // the setting stays
    expect(m.ownThemes.restore({ id: 'serra', src: text('serra') })?.id).toBe('serra'); // though the setting names it
    expect(m.theme.active).toMatchObject({ id: 'serra', background: '#101820' });
    expect(m.theme.missing('dark')).toBeNull();
  });
});

describe('the start', () => {
  const use = async (id = 'serra') => {
    const m = await start();
    m.ownThemes.add(await read(m, `${id}.yaml`, text(id)));
    m.theme.setMode('dark');
    m.theme.choose('dark', m.ownThemes.choices[0]);
    return m;
  };
  it('draws a file at once, with neither the catalogue nor the reader', async () => {
    await use();
    vi.doMock('./catalogue.ts', () => {
      throw new Error('not needed');
    });
    const { theme } = await (async () => {
      vi.resetModules();
      document.documentElement.removeAttribute('style');
      return import('../theme.svelte.ts');
    })();
    expect(theme.init()).toBeUndefined();
    expect(css('--color-background')).toBe('#101820');
    theme.destroy();
    vi.doUnmock('./catalogue.ts');
    expect(localStorage.getItem('lumi.v2.theme-cache')).not.toContain('serra'); // one source for a file
  });
  it('a tampered entry reaches no style, and is resolved again from its text', async () => {
    await use();
    for (const resolved of [{ colors: 'red;} body{display:none' }, { colors: `${'a'.repeat(167)}g` }, { colors: { length: 168 } }, 'x', null, undefined]) {
      localStorage.setItem(FILE + 'serra', JSON.stringify({ ...entry('serra'), resolved }));
      const m = await start();
      expect(document.documentElement.getAttribute('style') ?? '').not.toMatch(/display|body|url/);
      expect(m.theme.active.id).toBe(DEFAULT_PAIR.dark.id);
      m.ownThemes.load(true);
      expect(entry('serra').resolved.colors).toMatch(/^[0-9a-f]{168}$/);
      expect(m.theme.active).toMatchObject({ id: 'serra', background: '#101820' });
    }
  });
  it('what an older version resolved is drawn first, then resolved again', async () => {
    await use();
    localStorage.setItem(FILE + 'serra', JSON.stringify({ ...entry('serra'), derive: 0, resolved: { colors: DEFAULT_PAIR.light.colors } }));
    vi.useFakeTimers();
    try {
      const m = await start();
      expect(m.theme.active.background).toBe('#' + DEFAULT_PAIR.light.colors.slice(0, 6));
      await vi.advanceTimersByTimeAsync(1500);
      vi.useRealTimers();
      await vi.waitFor(() => expect(m.theme.active.background).toBe('#101820'));
      expect(entry('serra').derive).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });
  it('a broken entry stops nothing: it is listed with its errors and can be removed', async () => {
    localStorage.setItem(FILE + 'a', '{not json');
    localStorage.setItem(FILE + 'b', JSON.stringify({ v: 1, src: 'lumi-theme: 1\nname: B\n' }));
    localStorage.setItem(FILE + 'c', JSON.stringify({ v: 1, src: text('c') }));
    const m = await start();
    m.ownThemes.load(true);
    expect(m.ownThemes.list.map((t) => [t.id, t.errors[0]?.code])).toEqual([['a', 'unreadable'], ['b', 'missing_key'], ['c', undefined]]);
    expect(m.ownThemes.choices.map((t) => t.id)).toEqual(['c']);
    m.ownThemes.remove('a');
    expect(localStorage.getItem(FILE + 'a')).toBeNull();
  });
});

describe('another tab', () => {
  it('its change shows here; reading it writes nothing back', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
    const m = await start();
    m.ownThemes.load();
    m.ownThemes.add(await read(m, 'serra.yaml', text('serra')));
    m.theme.setMode('dark');
    m.theme.choose('dark', m.ownThemes.choices[0]);
    const other = await read(m, 'serra.yaml', text('serra', 'background: "#201018"'));
    localStorage.setItem(FILE + 'serra', JSON.stringify({ v: 1, src: other.text, resolved: { colors: other.theme!.colors }, derive: 99, rev: 'newer' }));
    const write = vi.spyOn(localStorage, 'setItem');
    tell(FILE + 'serra');
    expect(m.theme.active.background).toBe('#201018');
    expect(m.ownThemes.choices[0].colors).toBe(other.theme!.colors);
    expect(write).not.toHaveBeenCalled(); // two versions would answer each other forever
    localStorage.removeItem(FILE + 'serra');
    tell(FILE + 'serra');
    await vi.waitFor(() => expect(m.theme.missing('dark')).toBe('serra'));
    expect(m.ownThemes.list).toEqual([]);
  });
});

describe('hostile files', () => {
  it('size and encoding are checked before anything is read', async () => {
    const m = await start();
    const big = file('x.json', '');
    Object.defineProperty(big, 'size', { value: 1024 * 1024 + 1 });
    const body = vi.spyOn(big, 'arrayBuffer');
    expect((await m.readThemeFile(big))[0].errors).toEqual([{ code: 'import_too_large' }]);
    expect(body).not.toHaveBeenCalled();
    expect((await read(m, 'x.yaml', new Uint8Array([0xff, 0xfe, 0x41]))).errors).toEqual([{ code: 'not_text' }]);
    expect((await read(m, 'x.yaml', text('x') + '#'.repeat(8192))).errors).toEqual([{ code: 'too_large' }]);
    const gone = file('x.yaml', '');
    vi.spyOn(gone, 'arrayBuffer').mockRejectedValue(new Error('a folder'));
    expect((await m.readThemeFile(gone))[0].errors).toEqual([{ code: 'unreadable' }]);
  });
  it('a file name is cut and cleaned before it is shown', async () => {
    const m = await start();
    const { source } = await read(m, `${'a'.repeat(60)}\u202e.json`, '{');
    expect(source).toBe(`${'a'.repeat(39)}…`);
    expect((await read(m, 'x\u202eoãç.json', '{')).source).toBe('x\ufffdoãç.json');
  });
  it('tones 1 to 6 can be read whatever the file says; the wordmark takes them as they are', async () => {
    const { contrast, mix } = await import('../prose-palette.ts');
    const m = await start();
    m.theme.setMode('dark');
    for (const [bg, fg] of [['#101820', '#f0f0f0'], ['#fafafa', '#202020']]) {
      const src = `lumi-theme: 1\nid: igual\nname: x\ncolors:\n  background: "${bg}"\n  text: "${fg}"\n  primary: "#c04040"\n  logo: ["${bg}", "#808080"]\n`;
      m.ownThemes.put('igual', src);
      m.theme.choose('dark', m.ownThemes.choices[0]);
      const t = m.theme.active;
      expect(css('--color-logo-0')).toBe(bg);
      for (let n = 1; n <= 6; n++) {
        const ink = css(`--palette-${n}-text`);
        for (const on of [t.background, t.overlayBg, t.selectedBg]) {
          expect(contrast(css(`--palette-${n}`), on)).toBeGreaterThanOrEqual(3);
          expect(contrast(ink, on)).toBeGreaterThanOrEqual(4.5);
        }
        expect(contrast(ink, mix(ink, t.background, 0.12))).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
  it('an older file is never refused for its text: it can be read, and says so', async () => {
    const { loadTheme } = await import('./resolve.ts');
    const { contrast } = await import('../prose-palette.ts');
    for (const [bg, fg] of [['#fefefe', '#ffffff'], ['#010101', '#000000'], ['#777777', '#787878'], ['#ffffff', '#ffffff'], ['#808080', '#7f7f7f']]) {
      const r = loadTheme(`name: x\nbackground: "${bg}"\ntext: "${fg}"\n`, 'x');
      expect(contrast(`#${r.theme!.colors.slice(18, 24)}`, bg), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      expect(r.warnings.filter((w) => w.code === 'contrast' && w.key === 'text')).toHaveLength(1);
    }
  });
  it('a note is not a theme; an older terminal file is', async () => {
    const m = await start();
    expect((await read(m, 'nota.md', '# Uma nota\n')).errors).toEqual([{ code: 'import_unsupported' }]);
    expect((await read(m, 'meu.yaml', 'name: Meu Tema\nis_dark: true\n')).theme).toMatchObject({ id: 'Meu Tema', appearance: 'dark' });
  });
  it('no name, id or colour of a file is written to a log', async () => {
    const spies = (['log', 'warn', 'error', 'info', 'debug'] as const).map((k) => vi.spyOn(console, k));
    const m = await start();
    m.ownThemes.add(await read(m, 'x.yaml', text('segredo')));
    await read(m, 'segredo.yaml', 'lumi-theme: 1\nname: segredo\ncolors:\n  text: segredo\n');
    localStorage.setItem(FILE + 'segredo', '{');
    m.ownThemes.load(true);
    m.ownThemes.remove('segredo');
    for (const s of spies) expect(s).not.toHaveBeenCalled();
  });
  it('a file made to be slow is not', async () => {
    const { importTheme } = await import('./import.ts');
    const { loadTheme } = await import('./resolve.ts');
    const fill = (s: string, n = 1024 * 1024) => s.repeat(Math.floor(n / s.length));
    const all = {
      'blank lines': fill('\n'),
      spaces: 'x' + fill(' '),
      'doctypes never closed': '<' + fill('<!DOCTYPE '),
      'tags never closed': '<plist' + fill('<a '),
      'comments never closed': '<plist>' + fill('<!--'),
      'long keys, nested': `colors:\n  ${'k'.repeat(400_000)}:\n` + fill('    a:\n', 500_000),
      'TOML brackets': '[colors]\na = ' + fill('['),
      'TOML tables': '[colors]\n' + fill('[a]\n', 1_000_000),
      'JSON commas': '{"a":[' + fill('[],', 1_000_000),
      'open strings': '{' + fill('"\\'),
    };
    for (const [name, body] of Object.entries(all)) {
      const t0 = performance.now();
      importTheme(body, 'x');
      expect(performance.now() - t0, name).toBeLessThan(3000); // a quadratic scan takes minutes
    }
    const t0 = performance.now();
    loadTheme('name: x\nlogo_colors:\n' + '- x\n'.repeat(2040), 'x');
    loadTheme('lumi-theme: 1\nname: x\n' + 'x '.repeat(4000), 'x');
    expect(performance.now() - t0).toBeLessThan(1000);
  });
  it('a key named after an object’s own does nothing', async () => {
    const m = await start();
    expect((await read(m, 'x.json', '{"__proto__":{"name":"x"},"colors":{"__proto__":{"editor.background":"#000000","foreground":"#ffffff"}}}')).errors).toEqual([{ code: 'import_unsupported' }]);
    const c = await read(m, 'x.yaml', text('constructor'));
    expect(m.ownThemes.add(c)?.id).toBe('constructor');
    expect(({} as Record<string, unknown>).name).toBeUndefined();
  });
});

describe('export', () => {
  it('gives the same theme back, under the id it has here', async () => {
    const m = await start();
    m.ownThemes.add(await read(m, 'x.yaml', text('nord')));
    const t = m.ownThemes.list[0];
    const f = m.exportTheme(t);
    expect(f.name).toBe('nord-2.yaml');
    expect((await read(m, f.name, f.text)).theme).toEqual(t.theme);
  });
  it('an older terminal file is written in this format', async () => {
    const m = await start();
    m.ownThemes.add(await read(m, 'x.yaml', 'name: Meu Tema\nis_dark: true\nbackground: 233\ntext: #333\nprimary: #f96\n'));
    const t = m.ownThemes.list[0];
    const f = m.exportTheme(t);
    expect(f.name).toBe('meu-tema.yaml');
    expect(f.text).toMatch(/^lumi-theme: 1\nid: meu-tema\nname: "Meu Tema"\n/);
    expect((await read(m, f.name, f.text)).theme!.colors).toBe(t.theme!.colors);
  });
  it('a name Windows keeps for a device is not a file name', async () => {
    const m = await start();
    m.ownThemes.add(await read(m, 'x.yaml', text('con')));
    expect(m.exportTheme(m.ownThemes.list[0]).name).toBe('con-theme.yaml');
  });
});

// The cases with files (SPEC-THEMES §8.1, §8.2). Here a theme is kept by id,
// so the last file of an id is the one that is.
interface Choose { name: string; files: { name: string; text: string }[] | null; slot: ThemeSlot; id: string; expect: { choice: { id: string; from: string; missing?: string } } }
const vectors = { ...import.meta.glob('/spec/vectors/themes/choose.cases.json', { eager: true, import: 'default' }), ...import.meta.glob('../../../../spec/vectors/themes/choose.cases.json', { eager: true, import: 'default' }) };
const choose = (Object.values(vectors)[0] as { cases: Choose[] } | undefined)?.cases.filter((c) => c.files) ?? [];
describe.skipIf(!choose.length)('which theme is used (vectors/themes/choose.cases.json), with files', () => {
  for (const c of choose)
    it(c.name, async () => {
      const first = await start();
      for (const f of [...c.files!].sort((a, b) => (a.name < b.name ? -1 : 1))) {
        if (!/^[^.].*\.ya?ml$/.test(f.name)) continue;
        const r = await read(first, f.name, f.text);
        if (r.theme) first.ownThemes.put(r.theme.id, f.text);
      }
      localStorage.setItem(KEY, JSON.stringify({ mode: c.slot, [`${c.slot}Name`]: c.id }));
      const { theme } = await start();
      const { choice } = c.expect;
      expect(theme.active.id).toBe(choice.from === 'fallback' ? DEFAULT_PAIR[c.slot].id : choice.id);
      expect(theme.missing(c.slot)).toBe(choice.missing ?? null);
      if (choice.from === 'builtin') expect(theme.active.background).toBe('#' + findBuiltin(choice.id)!.colors.slice(0, 6));
      if (choice.from === 'file') expect(first.ownThemes.list.map((t) => t.id)).toContain(choice.id);
    });
});
