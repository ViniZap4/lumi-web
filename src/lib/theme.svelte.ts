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
import { FLOOR, inkOf, inkOn, proseVars, pull } from './prose-palette.ts';

const STORAGE_KEY = 'lumi.v2.theme';
/** The colours of the chosen built-ins: `{rev, themes: {id: colours | null}}`,
 *  null when no theme has that id. */
const CACHE_KEY = 'lumi.v2.theme-cache';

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
function write(key: string, v: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    // full or blocked: it applies to this tab
  }
}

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
    r.setProperty(cssName(s), pull(t[s], ink, FLOOR.text, [t.background, t.overlayBg]));
    r.setProperty(tone, fill);
    r.setProperty(tone + '-ink', inkOn(fill, t));
    // An icon or a line, not a fill (§6.2).
    r.setProperty(tone + '-icon', pull(fill, ink, FLOOR.ui, [t.background, t.overlayBg, t.selectedBg]));
  }
  t.logoColors.forEach((c, i) => r.setProperty(`--color-logo-${i}`, c));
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
  /** Colours by id; null: no such theme. Absent: not known yet. */
  private known = $state.raw<ReadonlyMap<string, string | null>>(new Map());
  readonly settings: ThemeSettings = $derived({
    mode: this.chosen.mode ?? 'auto',
    darkName: this.chosen.darkName ?? DEFAULT_PAIR.dark.id,
    lightName: this.chosen.lightName ?? DEFAULT_PAIR.light.id,
  });
  active = $state.raw<Theme>(unpack(DEFAULT_PAIR.dark.id, DEFAULT_PAIR.dark.colors));
  private query: MediaQueryList | null = null;

  /** Applies the theme in use. A promise when its colours have to load. */
  init(): Promise<void> | void {
    const s = read(STORAGE_KEY);
    const id = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);
    this.chosen = {
      ...(['auto', 'dark', 'light'].includes(s.mode as string) ? { mode: s.mode as ThemeMode } : {}),
      ...(id(s.darkName) ? { darkName: id(s.darkName) } : {}),
      ...(id(s.lightName) ? { lightName: id(s.lightName) } : {}),
    };
    const kept = read(CACHE_KEY);
    const themes = kept.rev === REV && kept.themes && typeof kept.themes === 'object' ? Object.entries(kept.themes) : [];
    this.known = new Map([
      ...themes.filter((e): e is [string, string | null] => e[1] === null || (typeof e[1] === 'string' && PACKED.test(e[1]))),
      ...SLOTS_OF_CHOICE.map((k) => [DEFAULT_PAIR[k].id, DEFAULT_PAIR[k].colors] as const),
    ]);
    if (!this.query && typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      this.query = window.matchMedia('(prefers-color-scheme: dark)');
      this.query.addEventListener('change', this.apply);
    }
    const missing = SLOTS_OF_CHOICE.filter((k) => !this.known.has(this.settings[FIELD[k]]));
    const wait = missing.includes(this.slot);
    if (!wait) this.apply();
    if (!missing.length) return;
    const loaded = this.load();
    if (wait) return loaded;
  }

  /** Looks the chosen ids up in the catalogue and keeps their colours. */
  private async load(): Promise<void> {
    try {
      const { findBuiltin } = await import('./themes/catalogue.ts');
      const now = SLOTS_OF_CHOICE.map((k) => this.settings[FIELD[k]]);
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
  }

  private store(change: Partial<ThemeSettings>): void {
    this.chosen = { ...this.chosen, ...change };
    write(STORAGE_KEY, this.chosen);
    mirrorSettings();
    this.apply();
  }

  /** Keeps the two in use; the default pair is in the code. */
  private keep(): void {
    const ids = SLOTS_OF_CHOICE.map((k) => this.settings[FIELD[k]]).filter((id) => id !== DEFAULT_PAIR.dark.id && id !== DEFAULT_PAIR.light.id);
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
