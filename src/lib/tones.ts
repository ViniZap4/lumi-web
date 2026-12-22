// The tone vocabulary (SPEC-CORES-TIPOS §2): semantic colour NAMES that
// kinds, issue types, folders and statuses store; the active theme turns
// them into colours. `toneVar` is the only place the web maps a tone to
// CSS; components never hold a hex. Held to spec/vectors/kindstyle/tones.json.

/** A stored tone: 9 names, `-strong` (not on ink/muted), palette 1–6. */
export const TONE_RE = /^(ink|muted)$|^(primary|secondary|accent|success|warning|danger|info)(-strong)?$|^[1-6]$/;

export const BASE_TONES = ['ink', 'muted', 'primary', 'secondary', 'accent', 'success', 'warning', 'danger', 'info'] as const;
export const STRONG_TONES = ['primary', 'secondary', 'accent', 'success', 'warning', 'danger', 'info'] as const;
export const PALETTE_TONES = ['1', '2', '3', '4', '5', '6'] as const;

/** Every valid tone, in picker order (names, their `-strong`, palette). */
export const ALL_TONES: readonly string[] = [...BASE_TONES, ...STRONG_TONES.map((t) => `${t}-strong`), ...PALETTE_TONES];

/** The theme variable of each base tone (tones.json `web`). */
export const TONE_WEB_VAR: Readonly<Record<string, string>> = {
  ink: '--ink-1',
  muted: '--ink-3',
  primary: '--color-primary',
  secondary: '--color-secondary',
  accent: '--color-accent',
  success: '--ok',
  warning: '--color-warning',
  danger: '--color-error',
  info: '--color-info',
};

export function validTone(v: unknown): v is string {
  return typeof v === 'string' && TONE_RE.test(v);
}

/** `danger-strong` and friends: drawn with the strong treatment (§9). */
export function isStrongTone(tone: string | null | undefined): boolean {
  return !!tone && tone.endsWith('-strong');
}

/** The CSS colour of a tone (`var(...)`), or null for an invalid one. A
 *  `-strong` tone is a fill (SPEC-THEMES §6.2): what is written on it takes
 *  `toneInk`, and as an icon or a line it is `toneIcon`. */
export function toneVar(tone: string | null | undefined): string | null {
  if (!validTone(tone)) return null;
  if (/^[1-6]$/.test(tone)) return `var(--palette-${tone})`;
  if (tone.endsWith('-strong')) {
    return `var(--tone-${tone}, var(${TONE_WEB_VAR[tone.slice(0, -'-strong'.length)]}))`;
  }
  return `var(${TONE_WEB_VAR[tone]})`;
}

/** A tone drawn as text (or as the fill under the page's colour): 1 to 6 are
 *  held to 4.5:1 there; the named tones already are (theme.svelte.ts). */
export function toneText(tone: string | null | undefined): string | null {
  return tone && /^[1-6]$/.test(tone) ? `var(--palette-${tone}-text, var(--palette-${tone}))` : toneVar(tone);
}

/** A tone drawn as an icon or a line: `-strong` is held to 3:1 there. */
export function toneIcon(tone: string | null | undefined): string | null {
  return isStrongTone(tone) && validTone(tone) ? `var(--tone-${tone}-icon, ${toneVar(tone)})` : toneVar(tone);
}

/** What reads on the fill of a `-strong` tone (§6.3). */
export function toneInk(tone: string): string {
  return `var(--tone-${tone}-ink, var(--color-background))`;
}
