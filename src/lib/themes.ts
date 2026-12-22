// What a theme is here, small enough for the first load. The built-in
// themes are generated from the shared catalogue (SPEC-THEMES §8.0): the
// default pair is in the first load (themes/defaults.gen.ts), the rest in a
// lazy chunk (themes/catalogue.ts).
import { contrast } from './prose-palette.ts';
import type { ThemeMode } from './types.ts';

export const SLOTS = ['background', 'overlayBg', 'selectedBg', 'text', 'textDim', 'muted', 'border', 'separator', 'primary', 'secondary', 'accent', 'success', 'warning', 'error', 'info'] as const;
/** The slots that are tones too; the tone of `error` is called `danger`. */
export const TONES = ['primary', 'secondary', 'accent', 'success', 'warning', 'error', 'info'] as const;
export type Slot = (typeof SLOTS)[number];
export type ToneSlot = (typeof TONES)[number];

export interface Theme extends Record<Slot, string> {
  /** What the settings store; never shown. */
  id: string;
  isDark: boolean;
  logoColors: string[];
  /** The fill of each `-strong` tone (§6.2). */
  strong: Record<ToneSlot, string>;
}

/** A theme as it is kept: its 28 colours in one string (slots, six logo
 *  colours, strong tones), so whatever matches PACKED holds only colours. */
export interface PackedTheme {
  id: string;
  colors: string;
}
export const PACKED = /^(?:[0-9a-f]{6}){28}$/;

export function unpack(id: string, colors: string): Theme {
  const hex = colors.match(/.{6}/g)!.map((h) => '#' + h);
  const slots = Object.fromEntries(SLOTS.map((s, i) => [s, hex[i]])) as Record<Slot, string>;
  return {
    ...slots,
    id,
    isDark: contrast(slots.text, '#000000') > contrast(slots.background, '#000000'),
    logoColors: hex.slice(15, 21),
    strong: Object.fromEntries(TONES.map((s, i) => [s, hex[21 + i]])) as Record<ToneSlot, string>,
  };
}

/** `overlayBg` → `--color-overlay-bg`. */
export const cssName = (slot: string): string => '--color-' + slot.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());

export type ThemeSlot = 'dark' | 'light';
export interface ThemeSettings {
  mode: ThemeMode;
  darkName: string;
  lightName: string;
}
