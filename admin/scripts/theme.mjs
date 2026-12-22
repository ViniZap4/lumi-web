// @ts-nocheck
// One theme's slots -> the panel's colours. The planes, inks and washes are computed here, once, so that every theme
// (and every theme added later) reaches the same contrast; the pages only ever use the token names.
import { ensure, luminance, mix, ratio } from './contrast.mjs';

/** A little over AA, because the browser composites the washes with its own rounding. */
export const FLOOR = 4.6;
/** What a control's outline needs against the planes around it (WCAG 1.4.11). */
export const LINE_FLOOR = 3.05;
/** The strongest wash of a tone behind text: the lamp, a notice, a chip, the glow of the front door. */
export const WASH = 17;
/** How much text there is in a button, at rest and under the pointer, and in a quiet field (theme.css). */
export const FILL = 9;
export const FILL_HOVER = 14;
export const QUIET = 6;
/** Two planes closer than this do not tell apart: an edge does (ADMIN-DESIGN §14). */
export const EDGE_FLOOR = 1.08;

/**
 * The page you read sits on the lighter plane and the navigation in the well, in light themes too (ADMIN-DESIGN §3).
 * The web app still reads on `background`; if it keeps that, `return [t.background, t.overlay]` is the whole change.
 */
export const planesOf = (t) => (luminance(t.background) >= luminance(t.overlay) ? [t.background, t.overlay] : [t.overlay, t.background]);

/** Every opaque colour text may sit on: the planes, a raised fill, and a wash of each tone over the planes. */
export function surfacesOf(c) {
	const planes = [c['plane-read'], c['plane-sunk'], c['plane-list'], c['plane-panel']];
	const tones = ['color-primary', 'color-secondary', 'color-accent', 'color-error', 'color-warning', 'color-success'];
	return { planes: [...planes, c['surface-1'], c['surface-2']], lamp: planes.map((p) => mix(c['color-primary'], p, WASH)), wash: Object.fromEntries(tones.map((k) => [k, planes.map((p) => mix(c[k], p, WASH))])) };
}

const on = (fill) => (ratio('#ffffff', fill) >= ratio('#16161e', fill) ? '#ffffff' : '#16161e');

export function derive(t) {
	const dark = luminance(t.text) > luminance(t.background);
	const [read, sunk] = planesOf(t);
	const list = mix(read, sunk, 45);
	// One step above the page: a panel lifts off it in both modes (ADMIN-DESIGN §12).
	const panel = dark ? mix(t.text, read, 5) : '#ffffff';
	const planes = [read, sunk, list, panel];
	const to = dark ? '#ffffff' : '#000000';
	// Washes are cut from the corrected tone, and the correction depends on the wash: settle in a few rounds.
	const tone = (hex, extra = []) => {
		let c = hex;
		for (let n = 0; n < 6; n++) {
			const next = ensure(c, [...base(), ...extra, ...planes.map((p) => mix(c, p, WASH))], to, FLOOR);
			if (next === c) break;
			c = next;
		}
		return c;
	};
	let text = t.text;
	let primary = t.primary;
	const base = () => [...planes, mix(text, read, 7), mix(text, panel, FILL), ...planes.map((p) => mix(primary, p, WASH))];
	for (let n = 0; n < 4; n++) {
		primary = tone(t.primary);
		text = ensure(t.text, base(), to, FLOOR);
	}
	const secondary = tone(t.secondary);
	const accent = tone(t.accent);
	const error = tone(t.error);
	const warning = tone(t.warning);
	const success = tone(t.success);
	const all = [...base(), mix(text, panel, FILL_HOVER), ...[secondary, accent, error, warning, success].flatMap((c) => planes.map((p) => mix(c, p, WASH)))];
	text = ensure(text, all, to, FLOOR);
	// The quieter inks stay off the coloured notices, where only `ink-1` and the tone itself are used.
	const ink = (pct) => {
		for (let p = pct; p <= 100; p += 2) {
			const c = mix(text, read, p);
			if (Math.min(...base().map((b) => ratio(c, b))) >= FLOOR) return c;
		}
		return text;
	};
	const line = (() => {
		for (let p = 0; p <= 100; p += 2) {
			const c = mix(text, t.border, p);
			if (Math.min(ratio(c, read), ratio(c, sunk), ratio(c, panel)) >= LINE_FLOOR) return c;
		}
		return text;
	})();
	const edge = (a, b) => (ratio(a, b) < EDGE_FLOOR ? 'var(--hairline-soft)' : 'transparent');
	return {
		dark,
		edges: { 'panel-edge': edge(panel, read), 'frame-edge': edge(sunk, read) },
		colors: {
			'plane-read': read,
			'plane-sunk': sunk,
			'plane-list': list,
			'plane-panel': panel,
			'surface-1': mix(text, read, 3.5),
			'surface-2': mix(text, read, 7),
			'ink-1': text,
			'ink-2': ink(80),
			'ink-3': ink(62),
			'ink-4': ensure(mix(text, read, 36), [read], text, 2.2),
			'color-primary': primary,
			'color-secondary': secondary,
			'color-accent': accent,
			'color-error': error,
			'color-warning': warning,
			'color-success': success,
			'color-info': tone(t.info),
			'color-border': t.border,
			'line-field': line,
			'on-primary': on(primary),
			'on-error': on(error),
			'on-warning': on(warning),
			'logo-0': t.logo[0],
			'logo-1': t.logo[1],
			'logo-2': t.logo[2]
		}
	};
}

/** The declarations of one theme, ready for a rule. */
export function css({ dark, colors, edges }) {
	const shadow = dark ? '--shadow-rgb:4 6 14;--shadow-a:.5;color-scheme:dark' : '--shadow-rgb:40 48 80;--shadow-a:.22;color-scheme:light';
	return `${Object.entries({ ...colors, ...edges }).map(([k, v]) => `--${k}:${v}`).join(';')};${shadow}`;
}

// ---- sources -----------------------------------------------------------------------

const HEX = /^#[0-9a-f]{6}$/;
const SLOTS = ['background', 'overlay', 'text', 'border', 'primary', 'secondary', 'accent', 'success', 'error', 'warning', 'info'];

function checked(t) {
	const bad = [...SLOTS.map((k) => [k, t[k]]), ...[0, 1, 2].map((n) => [`logo ${n}`, t.logo?.[n]])].filter(([, v]) => !HEX.test(v ?? ''));
	if (!/^[a-z0-9][a-z0-9-]*$/.test(t.id) || bad.length) throw new Error(`theme ${t.id}: ${bad.map(([k, v]) => `${k} = ${v}`).join(', ')}`);
	return t;
}

/** While `tokyo-day` is the default (settings registry 4): its saturated blue text makes the panel's labels read as links. */
const PANEL_LIGHT = { primary: '#225dac', secondary: '#7440b7', accent: '#006688', background: '#e1e2e7', overlay: '#f4f4f7', text: '#343b58', error: '#b81846', warning: '#735933', info: '#006688' };

/** The shared catalogue (`spec/themes/catalog.json`, SPEC-THEMES §8.0), in the order of its picker. */
export function fromCatalogue(doc, defaults) {
	if (doc.format !== 'lumi-theme-catalogue/1') throw new Error(`unknown catalogue format ${doc.format}`);
	const own = (id) => (id === 'tokyo-day' && id === defaults.light ? PANEL_LIGHT : {});
	return doc.themes.map((t) => checked({ ...t.colors, ...own(t.id), id: t.id, name: { pt: t.name['pt-BR'], en: t.name.en }, aliases: t.aliases }));
}
