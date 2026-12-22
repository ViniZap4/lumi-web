import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { AA, luminance, mix, ratio } from '../../scripts/contrast.mjs';
import { EDGE_FLOOR, FILL, FILL_HOVER, LINE_FLOOR, QUIET, surfacesOf } from '../../scripts/theme.mjs';
import { themeCss } from './server/theme.ts';
import { THEME_CSS } from './server/themes.gen.ts';
import { DEFAULTS, THEME_LIST } from './themes.gen.ts';
import { THEMES, themeOf } from './theme.ts';

// LUMI-92: every ink and tone reaches AA wherever it is drawn, in every theme the generator was given.
const INKS = ['ink-1', 'ink-2', 'ink-3'];
const TONES = ['color-primary', 'color-secondary', 'color-accent', 'color-error', 'color-warning', 'color-success'];
const colorsOf = (css: string) => Object.fromEntries([...css.matchAll(/--([a-z0-9-]+):(#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]));
const worst = (fg: string, bgs: readonly string[]) => Math.min(...bgs.map((b) => ratio(fg, b)));

describe('theme contrast (AA)', () => {
	it('covers the whole list', () => {
		expect(Object.keys(THEME_CSS)).toEqual(THEME_LIST.map((t) => t.id));
		expect(THEME_LIST.length).toBe(73);
	});
	it.each(Object.entries(THEME_CSS))('%s', (_, css) => {
		const c = colorsOf(css);
		const s = surfacesOf(c);
		for (const k of [...INKS, ...TONES]) expect(worst(c[k], [...s.planes, ...s.lamp]), k).toBeGreaterThanOrEqual(AA);
		for (const k of TONES) {
			expect(worst(c[k], s.wash[k]), `${k} on its own wash`).toBeGreaterThanOrEqual(AA);
			expect(worst(c['ink-1'], s.wash[k]), `text on the ${k} wash`).toBeGreaterThanOrEqual(AA);
		}
		for (const under of [c['plane-read'], c['plane-panel']]) {
			expect(ratio(c['ink-1'], mix(c['ink-1'], under, FILL_HOVER)), 'a button').toBeGreaterThanOrEqual(AA);
			expect(ratio(c['color-error'], mix(c['ink-1'], under, FILL)), 'a button that takes away').toBeGreaterThanOrEqual(AA);
		}
		expect(ratio(c['ink-3'], mix(c['ink-1'], c['plane-read'], QUIET)), 'the hint in a quiet field').toBeGreaterThanOrEqual(AA);
		for (const k of ['primary', 'error', 'warning']) expect(ratio(c[`on-${k}`], c[`color-${k}`]), `on-${k}`).toBeGreaterThanOrEqual(AA);
		expect(worst(c['line-field'], [c['plane-read'], c['plane-sunk'], c['plane-panel']]), 'the outline of a field').toBeGreaterThanOrEqual(LINE_FLOOR - 0.05);
	});
	it('the page you read is the lighter plane in every theme', () => {
		for (const [id, css] of Object.entries(THEME_CSS)) {
			const c = colorsOf(css);
			expect(ratio(c['plane-read'], '#000000'), id).toBeGreaterThanOrEqual(ratio(c['plane-sunk'], '#000000'));
		}
	});
});

it('planes that do not tell apart have an edge between them, and only those', () => {
	for (const [id, css] of Object.entries(THEME_CSS)) {
		const c = colorsOf(css);
		for (const [name, plane] of [['panel-edge', 'plane-panel'], ['frame-edge', 'plane-sunk']]) {
			expect(css, `${id} ${name}`).toContain(`--${name}:${ratio(c[plane], c['plane-read']) < EDGE_FLOOR ? 'var(--hairline-soft)' : 'transparent'}`);
		}
	}
});

it('a panel is never darker than the page, and only a white page has none to climb: its outline is left', () => {
	for (const [id, css] of Object.entries(THEME_CSS)) {
		const c = colorsOf(css);
		if (c['plane-read'] === '#ffffff') expect(c['plane-panel'], id).toBe('#ffffff');
		else expect(luminance(c['plane-panel']), id).toBeGreaterThan(luminance(c['plane-read']));
	}
});

describe('the theme on the page', () => {
	it('is only the one in use, two for the system pair, and never what the request says', () => {
		expect(themeCss('dracula')).toBe(`:root{${THEME_CSS.dracula}}`);
		expect(themeCss('auto')).toContain(THEME_CSS[DEFAULTS.light]);
		for (const bad of ['</style><script>', 'constructor', '__proto__', '', undefined]) expect(themeCss(bad)).toBe(themeCss('auto'));
		for (const choice of THEMES) expect(themeCss(choice).length, choice).toBeLessThan(2500);
		for (const choice of THEMES) expect(themeCss(choice)).toMatch(/^[-#:;{}()@.\w ]+$/);
	});
	it('the default pair keeps its own names in the picker', () => {
		expect(themeOf(DEFAULTS.dark)).toBe('dark');
		expect(themeOf('light')).toBe('light');
	});
});

// The admin image builds with only admin/ as its context: there is nothing to compare with.
const has = (path: string) => existsSync(new URL(path, import.meta.url));
const current = (script: string) =>
	expect(() => execFileSync(process.execPath, [fileURLToPath(new URL(`../../scripts/${script}`, import.meta.url)), '--check'], { stdio: 'pipe' })).not.toThrow();
it.skipIf(!has('../../../../spec/themes/catalog.json'))('gen-themes.mjs was run after the last change of the shared catalogue', () => current('gen-themes.mjs'));
it.skipIf(!has('../../../src/styles/tokens.css'))('sync-shared.mjs was run after the last change in the web app', () => current('sync-shared.mjs'));
