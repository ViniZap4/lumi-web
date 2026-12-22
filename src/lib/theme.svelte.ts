// The theme in use: the person's choice (one for dark, one for light), and
// its colours as CSS variables on :root. SPEC-THEMES §5, §6, §8.
//
// The first load holds the default pair only. The two themes in use are kept
// on this device (CACHE_KEY), so a start draws the right one at once; when
// they are not kept yet, or a new version changed the colours, `init`
// returns a promise and main.ts mounts after it: no other theme shows first.

import { PACKED, TONES, SLOTS, cssName, unpack, type PackedTheme, type Theme, type ThemeSettings, type ThemeSlot } from './themes.ts';
import { DEFAULT_PAIR, REV } from './themes/defaults.gen.ts';
import type { ThemeMode } from './types.ts';
import { mirrorSettings } from './settings/mirror.ts';
import { FLOOR, inkOf, inkOn, paletteVars, proseVars, pull, toneText } from './prose-palette.ts';

const STORAGE_KEY = 'lumi.v2.theme';
/** The colours of the chosen built-ins: `{rev, themes: {id: colours | null}}`,
 *  null when no theme has that id. */
const CACHE_KEY = 'lumi.v2.theme-cache';
/** A theme by file, one entry each: `{v, src, resolved: {colors}, derive, rev}`
 *  (themes/own.svelte.ts writes them; SPEC-THEMES §8.4). */
export const FILE_KEY = 'lumi.v2.theme-file.';
/** Grows when the same file gives other colours: entries are resolved again. */
export const DERIVE = 2;

const SLOTS_OF_CHOICE: readonly ThemeSlot[] = ['dark', 'light'];
const FIELD = { dark: 'darkName', light: 'lightName' } as const;

function read(key: string): Record<string, unknown> {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? 'null') as unknown;
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
/** False when the storage is full or blocked: it applies to this tab. */
function write(key: string, v: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(v));
    return true;
  } catch {
    return false;
  }
}

/** The stored choice, only what is valid in it. */
function stored(): Partial<ThemeSettings> {
  const s = read(STORAGE_KEY);
  const out: Partial<ThemeSettings> = {};
  if (['auto', 'dark', 'light'].includes(s.mode as string)) out.mode = s.mode as ThemeMode;
  for (const f of ['darkName', 'lightName'] as const) if (typeof s[f] === 'string' && s[f]) out[f] = s[f] as string;
  return out;
}

/** The longest a start waits for the colours of the theme in use. */
const WAIT_MS = 1500;

/** The one way a theme reaches the page. */
function applyTheme(t: Theme): void {
  if (typeof document === 'undefined') return;
  const r = document.documentElement.style;
  const ink = inkOf(t);
  for (const s of SLOTS) r.setProperty(cssName(s), t[s]);
  // The web draws a tone as text and as an icon with one variable, so it
  // holds the text floor (§6.1); most built-ins need no change.
  for (const s of TONES) {
    const tone = `--tone-${s === 'error' ? 'danger' : s}-strong`;
    const fill = t.strong[s];
    r.setProperty(cssName(s), toneText(t[s], t));
    r.setProperty(tone, fill);
    r.setProperty(tone + '-ink', inkOn(fill, t));
    // An icon or a line, not a fill (§6.2).
    r.setProperty(tone + '-icon', pull(fill, ink, FLOOR.ui, [t.background, t.overlayBg, t.selectedBg]));
  }
  // The wordmark takes them as they are; the tones 1 to 6 are held (§6.1).
  t.logoColors.forEach((c, i) => r.setProperty(`--color-logo-${i}`, c));
  for (const [k, v] of Object.entries(paletteVars(t))) r.setProperty(k, v);
  // Rich prose palette, contrast-checked per theme (lib/prose-palette.ts).
  for (const [k, v] of Object.entries(proseVars(t))) r.setProperty(k, v);
  // Native controls (scrollbars, form widgets) follow the theme.
  r.setProperty('color-scheme', t.isDark ? 'dark' : 'light');
  document.documentElement.dataset.theme = t.isDark ? 'dark' : 'light';
}

class ThemeStore {
  /** What the person chose, and nothing else: what is stored. A theme gets
   *  here only by `choose`, also when it is the default (§8.0). */
  private chosen = $state.raw<Partial<ThemeSettings>>({});
  /** What could not be stored: this tab's own. */
  private unsaved: Partial<ThemeSettings> = {};
  /** Colours by id; null: no such theme. Absent: not known yet. */
  private known = $state.raw<ReadonlyMap<string, string | null>>(new Map());
  readonly settings: ThemeSettings = $derived({
    mode: this.chosen.mode ?? 'auto',
    darkName: this.chosen.darkName ?? DEFAULT_PAIR.dark.id,
    lightName: this.chosen.lightName ?? DEFAULT_PAIR.light.id,
  });
  active = $state.raw<Theme>(unpack(DEFAULT_PAIR.dark.id, DEFAULT_PAIR.dark.colors));
  /** The ids of `known` that come from a file: never cached, never looked up
   *  in the catalogue. */
  private own = new Set<string>();
  /** A file in use was resolved by another version, or its entry is damaged. */
  private stale = false;
  private query: MediaQueryList | null = null;

  /** Applies the theme in use. A promise when its colours have to load: it
   *  settles in WAIT_MS at most, on the default until they arrive. */
  init(): Promise<void> | void {
    this.chosen = stored();
    const kept = read(CACHE_KEY);
    const themes = kept.rev === REV && kept.themes && typeof kept.themes === 'object' ? Object.entries(kept.themes) : [];
    this.known = new Map([
      ...themes.filter((e): e is [string, string | null] => e[1] === null || (typeof e[1] === 'string' && PACKED.test(e[1]))),
      ...SLOTS_OF_CHOICE.map((k) => [DEFAULT_PAIR[k].id, DEFAULT_PAIR[k].colors] as const),
    ]);
    if (!this.query && typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      this.query = window.matchMedia('(prefers-color-scheme: dark)');
      this.query.addEventListener('change', this.apply);
      window.addEventListener('storage', this.fromOtherTab);
    }
    const loaded = this.refresh();
    // After the first paint; the lists do it for every file when they open.
    if (this.stale) setTimeout(() => void import('./themes/own.svelte.ts').then((m) => m.ownThemes.load(true)).catch(() => {}), WAIT_MS);
    if (!loaded) return;
    let timer: ReturnType<typeof setTimeout>;
    const late = new Promise<void>((done) => {
      timer = setTimeout(() => {
        this.apply();
        done();
      }, WAIT_MS);
    });
    return Promise.race([loaded, late]).finally(() => clearTimeout(timer));
  }

  /** Draws the theme in use, now when its colours are here. A promise when
   *  they have to load; until then the page keeps what it has. */
  private refresh(): Promise<void> | void {
    // A file wins over a built-in with its id (§8.1).
    for (const k of SLOTS_OF_CHOICE) {
      const id = this.settings[FIELD[k]];
      const e = read(FILE_KEY + id);
      const colors = (e.resolved as { colors?: unknown } | undefined)?.colors;
      const ok = typeof colors === 'string' && PACKED.test(colors);
      if (e.src && (!ok || e.derive !== DERIVE || e.rev !== REV)) this.stale = true;
      if (ok) this.know(id, colors);
    }
    const missing = SLOTS_OF_CHOICE.filter((k) => !this.known.has(this.settings[FIELD[k]]));
    const wait = missing.includes(this.slot);
    if (!wait) this.apply();
    const loaded = missing.length ? this.load() : undefined;
    if (wait) return loaded;
  }

  private know(id: string, colors: string): void {
    this.own.add(id);
    this.known = new Map([...this.known, [id, colors]]);
  }

  /** The file with this id was saved, changed or removed; all of them without
   *  an id. `colors`: it could not be saved, and applies to this tab. */
  reload(id?: string, colors?: string): void {
    const gone = id === undefined ? this.own : new Set([id]);
    this.known = new Map([...this.known].filter(([x]) => !gone.has(x)));
    for (const x of [...gone]) this.own.delete(x);
    if (id !== undefined && colors) this.know(id, colors);
    void this.refresh();
  }

  private fromOtherTab = (e: StorageEvent): void => {
    if (e.key?.startsWith(FILE_KEY)) return this.reload(e.key.slice(FILE_KEY.length));
    if (e.key !== STORAGE_KEY && e.key !== null) return;
    this.chosen = { ...stored(), ...this.unsaved };
    if (e.key) void this.refresh();
    else this.reload();
  };

  /** Looks the chosen ids up in the catalogue and keeps their colours. */
  private async load(): Promise<void> {
    try {
      const { findBuiltin } = await import('./themes/catalogue.ts');
      const now = SLOTS_OF_CHOICE.map((k) => this.settings[FIELD[k]]).filter((id) => !this.own.has(id));
      this.known = new Map([...this.known, ...now.map((x) => [x, findBuiltin(x)?.colors ?? null] as const)]);
      this.keep();
    } catch {
      // Not reachable: the default now, and it is looked up on the next start.
    }
    this.apply();
  }

  /** Which of the two choices is on screen. */
  get slot(): ThemeSlot {
    const { mode } = this.settings;
    return mode === 'auto' ? (this.query?.matches ? 'dark' : 'light') : mode;
  }

  /** The chosen id of `slot` when no theme here has it: the default is drawn
   *  and the choice stays stored (§8.2). */
  missing(slot: ThemeSlot): string | null {
    const id = this.settings[FIELD[slot]];
    return this.known.get(id) === null ? id : null;
  }

  /** The id the person chose for `slot`; undefined when they never did. */
  choice(slot: ThemeSlot): string | undefined {
    return this.chosen[FIELD[slot]];
  }

  /** Every id a theme setting names, in this tab or in the storage, whether a
   *  theme here has it or not (§8.1). */
  named(): string[] {
    return [this.chosen, stored()].flatMap((s) => [s.darkName, s.lightName]).filter((x) => x !== undefined);
  }

  /** Puts a choice back by its id, or none: the default, and nothing stored. */
  restore(slot: ThemeSlot, id: string | undefined): void {
    this.store({ [FIELD[slot]]: id });
  }

  setMode(mode: ThemeMode): void {
    this.store({ mode });
  }

  choose(slot: ThemeSlot, t: PackedTheme): void {
    if (!PACKED.test(t.colors)) return;
    this.known = new Map([...this.known, [t.id, t.colors]]);
    this.store({ [FIELD[slot]]: t.id });
    this.keep();
  }

  destroy(): void {
    this.query?.removeEventListener('change', this.apply);
    this.query = null;
    if (typeof window !== 'undefined') window.removeEventListener('storage', this.fromOtherTab);
  }

  private store(change: Partial<ThemeSettings>): void {
    // Over what is stored now: another tab may have written since.
    this.unsaved = { ...this.unsaved, ...change };
    this.chosen = { ...stored(), ...this.unsaved };
    if (write(STORAGE_KEY, this.chosen)) this.unsaved = {};
    mirrorSettings();
    void this.refresh();
  }

  /** Keeps the two in use; the default pair is in the code. */
  private keep(): void {
    const ids = SLOTS_OF_CHOICE.map((k) => this.settings[FIELD[k]]).filter((id) => id !== DEFAULT_PAIR.dark.id && id !== DEFAULT_PAIR.light.id && !this.own.has(id));
    write(CACHE_KEY, { rev: REV, themes: Object.fromEntries(ids.map((id) => [id, this.known.get(id)])) });
  }

  private apply = (): void => {
    const id = this.settings[FIELD[this.slot]];
    const colors = this.known.get(id);
    const t = colors ? { id, colors } : DEFAULT_PAIR[this.slot];
    this.active = unpack(t.id, t.colors);
    applyTheme(this.active);
  };
}

export const theme = new ThemeStore();
