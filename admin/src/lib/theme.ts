import { DEFAULTS, THEME_LIST, type ThemeInfo } from './themes.gen.ts';

/** `auto` follows the system between the default pair; `light` and `dark` are that pair, whatever it is called. */
export type ThemeChoice = string;

export const THEME_COOKIE = 'lumi_admin_theme';
const FIXED = ['auto', 'light', 'dark'];
const DEFAULT_IDS: readonly string[] = [DEFAULTS.dark, DEFAULTS.light];

/** The themes of the picker besides the default pair, dark first. */
export const NAMED: { readonly dark: readonly ThemeInfo[]; readonly light: readonly ThemeInfo[] } = {
	dark: THEME_LIST.filter((t) => t.dark && !DEFAULT_IDS.includes(t.id)),
	light: THEME_LIST.filter((t) => !t.dark && !DEFAULT_IDS.includes(t.id))
};

export const THEMES: readonly ThemeChoice[] = [...FIXED, ...THEME_LIST.map((t) => t.id)];

/** Only known values reach the page: the cookie is attacker-settable on a shared host, the HTML is not. */
export function themeOf(raw: string | null | undefined): ThemeChoice {
	if (!raw) return 'auto';
	if (DEFAULT_IDS.includes(raw)) return raw === DEFAULTS.dark ? 'dark' : 'light';
	return FIXED.includes(raw) ? raw : (THEME_LIST.find((t) => t.id === raw || t.was?.includes(raw))?.id ?? 'auto');
}

/** Where to go back after the theme form posts without JavaScript: only a path of this panel, never another origin. */
export function backTo(raw: string | null): string {
	return raw && raw.length <= 512 && /^\/(?![/\\])[^\s\\]*$/.test(raw) ? raw : '/';
}
