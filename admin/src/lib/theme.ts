/**
 * The app's 12 themes (web-client/src/lib/themes.ts): `dark` and `light` are tokyo-night and tokyo-day (theme.css), the
 * other ten are generated into themes.gen.css (scripts/gen-themes.mjs). `auto` follows the system.
 */
export const NAMED_THEMES = [
	'catppuccin-mocha',
	'catppuccin-latte',
	'dracula',
	'lgbt-dark',
	'lgbt-light',
	'trans-dark',
	'trans-light',
	'transfem',
	'transmasc',
	'obsidian'
] as const;

export type ThemeChoice = 'auto' | 'light' | 'dark' | (typeof NAMED_THEMES)[number];

export const THEME_COOKIE = 'lumi_admin_theme';
export const THEMES: readonly ThemeChoice[] = ['auto', 'light', 'dark', ...NAMED_THEMES];

/** Only known values reach the page: the cookie is attacker-settable on a shared host, the HTML is not. */
export function themeOf(raw: string | null | undefined): ThemeChoice {
	return (THEMES as readonly (string | null | undefined)[]).includes(raw) ? (raw as ThemeChoice) : 'auto';
}

/** Where to go back after the theme form posts without JavaScript: only a path of this panel, never another origin. */
export function backTo(raw: string | null): string {
	return raw && raw.length <= 512 && /^\/(?![/\\])[^\s\\]*$/.test(raw) ? raw : '/';
}
