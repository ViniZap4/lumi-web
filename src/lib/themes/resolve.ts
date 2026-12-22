// From what a theme file says to every colour the app draws (SPEC-THEMES §4,
// §5, §6.2). Reference: spec/go/themes/resolve.go. The tones and `ink-4` are
// computed when the theme is drawn (prose-palette.ts). Pure, and lazy.
import { contrast, mix, pull } from '../prose-palette.ts';
import { PACKED, SLOTS, TONES, type PackedTheme } from '../themes.ts';
import { fromLCH, strongOf, toLCH } from './color.ts';
import { FILE_SLOTS, appSlot, baseOf, parseTheme, slotsOf, type Diag, type FileSlot, type FileTone, type ThemeFile } from './file.ts';

/** The colours of a theme in the packed form the app stores and draws. */
export interface Resolved extends PackedTheme {
  name: string;
  author?: string;
  appearance: 'dark' | 'light';
}
export interface Loaded {
  file?: ThemeFile;
  theme?: Resolved;
  errors: Diag[];
  warnings: Diag[];
}

const two = (x: number): number => Math.round(x * 100) / 100;

export function resolveTheme(f: ThemeFile): Loaded {
  const base = f.extends ? baseOf(f.extends) : null;
  const s = { ...(base ? slotsOf(base) : {}), ...f.slots } as Record<FileSlot, string>;
  let logo = f.logo.length ? f.logo : (base?.logoColors ?? []);
  const warnings: Diag[] = [];
  const hold = (k: FileSlot, toward: string, floor: number, on: string[]): void => {
    const to = pull(s[k], toward, floor, on);
    if (to === s[k]) return;
    const from = f.slots[k];
    if (from) warnings.push({ code: 'contrast', key: k, value: from, to, ratio: two(Math.min(21, ...on.map((x) => contrast(from, x)))), floor });
    s[k] = to;
  };

  // 1. Polarity and text.
  const bg = s.background;
  let dark = contrast(s.text, '#000000') > contrast(bg, '#000000');
  const ratio = contrast(s.text, bg);
  const pole = (): string => (dark ? '#ffffff' : '#000000');
  const reads = contrast(pull(s.text, pole(), 4.5, [bg]), bg) >= 4.5;
  if (!f.legacy && (ratio < 2 || !reads)) return { errors: [{ code: 'text_unreadable', key: 'text', ratio: two(ratio), floor: 4.5 }], warnings: [] };
  // An older file is never refused for this. Black or white always reaches the
  // floor, so the theme takes the other polarity (§7).
  if (!reads) dark = !dark;
  hold('text', pole(), 4.5, [bg]);
  const text = s.text;

  // 2. What the file leaves out.
  const p = s.primary;
  const [L, C, H] = toLCH(p);
  const turn = (d: number): string => (C < 0.03 ? p : fromLCH(L, C, H + d));
  const hue = (h: number): string => fromLCH(dark ? 0.76 : 0.52, Math.max(0.1, Math.min(0.15, C)), h);
  s.secondary ||= turn(45);
  s.accent ||= turn(-60);
  s.error ||= hue(20);
  s.warning ||= hue(80);
  s.success ||= hue(145);
  s.info ||= hue(235);
  s['text-dim'] ||= mix(text, bg, 0.62);
  s.muted ||= s['text-dim'];
  s.border ||= mix(text, bg, 0.22);
  s.separator ||= mix(text, bg, 0.12);
  s.selected ||= mix(p, bg, 0.16);
  s.overlay ||= dark ? mix(bg, '#000000', 0.84) : mix(bg, '#ffffff', 0.5);
  if (!logo.length) logo = f.legacy ? [s.primary, s.secondary, s.accent] : [s.primary, s.accent, s.secondary, s.success, s.warning, s.error];

  // 3. Floors. The surfaces give way before the colours, while the selected
  // row stays visible.
  const tones = TONES.filter((k) => contrast(s[k], bg) >= 3);
  const holds = (surface: string): boolean => contrast(text, surface) >= 4.5 && tones.every((k) => contrast(s[k], surface) >= 3);
  for (const k of ['overlay', 'selected'] as const) {
    let c = s[k];
    for (let i = 1; i <= 25 && !holds(c); i++) {
      const next = mix(s[k], bg, 1 - i * 0.04);
      if (k === 'selected' && contrast(text, c) >= 4.5 && contrast(next, bg) < 1.12) break;
      c = next;
    }
    if (c === s[k]) continue;
    const from = f.slots[k];
    if (from) warnings.push({ code: 'surface', key: k, value: from, to: c });
    s[k] = c;
  }
  const ink = dark ? text : mix(text, '#000000', 0.45);
  for (const k of ['text-dim', 'muted'] as const) hold(k, ink, 4.5, [bg, s.overlay]);
  hold('border', ink, 1.3, [bg]);
  for (const k of TONES) hold(k, ink, 3, [bg, s.overlay, s.selected]);

  const byApp = Object.fromEntries(FILE_SLOTS.map((k) => [appSlot(k), s[k]]));
  const all = [...SLOTS.map((k) => byApp[k]), ...[0, 1, 2, 3, 4, 5].map((i) => logo[i % logo.length]), ...TONES.map((k) => f.strong[(k === 'error' ? 'danger' : k) as FileTone] ?? strongOf(s[k]))];
  const colors = all.map((c) => c.slice(1)).join('');
  if (!PACKED.test(colors)) throw new Error('theme colours'); // never reached: every value above is a colour
  const appearance = f.appearance === 'dark' || f.appearance === 'light' ? f.appearance : dark ? 'dark' : 'light';
  return { file: f, theme: { id: f.id, name: f.name, ...(f.author ? { author: f.author } : {}), appearance, colors }, errors: [], warnings };
}

/** Reads a file and resolves it. */
export function loadTheme(text: string, stem: string): Loaded {
  const r = parseTheme(text, stem);
  if (!r.file) return { errors: r.errors, warnings: r.warnings };
  const t = resolveTheme(r.file);
  return { ...t, warnings: [...r.warnings, ...t.warnings] };
}
