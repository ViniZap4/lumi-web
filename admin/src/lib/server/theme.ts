import { themeOf } from '../theme.ts';
import { DEFAULTS } from '../themes.gen.ts';
import { THEME_CSS } from './themes.gen.ts';

/**
 * The colours of one choice, for the page's own `<style>`: a theme is about 1 KB and the catalogue holds dozens, so the
 * page carries only the one in use (two for `auto`). Every value was checked as `#rrggbb` when it was generated, and an
 * unknown choice reads as `auto`: nothing from the request reaches the style.
 */
export function themeCss(raw: string | null | undefined): string {
	const choice = themeOf(raw);
	const dark = `:root{${THEME_CSS[DEFAULTS.dark]}}`;
	const light = `:root{${THEME_CSS[DEFAULTS.light]}}`;
	if (choice === 'auto') return `${dark}@media (prefers-color-scheme:light){${light}}`;
	if (choice === 'dark') return dark;
	if (choice === 'light') return light;
	return `:root{${THEME_CSS[choice]}}`;
}
