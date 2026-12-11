// @ts-nocheck
// WCAG helpers shared by gen-themes.mjs and the contrast test: the panel's text tokens must reach AA (4.5:1) on
// every surface they sit on, in every theme (LUMI-92). Colours stay semantic tokens; only their values are nudged.
export const AA = 4.5;
const to = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hex = (c) => '#' + c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');
const lin = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
export const luminance = (h) => {
	const [r, g, b] = to(h).map(lin);
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const ratio = (a, b) => {
	const x = luminance(a), y = luminance(b);
	return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
/** color-mix(in srgb, a pct%, b) */
export const mix = (a, b, pct) => hex(to(a).map((v, i) => (v * pct) / 100 + (to(b)[i] * (100 - pct)) / 100));
const worst = (fg, bgs) => Math.min(...bgs.map((b) => ratio(fg, b)));
/** Nudge fg toward `toward` (white on dark themes, black on light) until it clears min on every bg. */
export function ensure(fg, bgs, toward, min = AA) {
	let c = fg;
	for (let p = 0; p <= 100 && worst(c, bgs) < min; p += 2) c = mix(toward, fg, p);
	return c;
}
/** Same as ensure, starting from color-mix(text pct%, background) and moving pct up toward text. */
export function ensureMix(text, background, pct, bgs, min = AA) {
	let c = mix(text, background, pct);
	for (let p = pct; p <= 100 && worst(c, bgs) < min; p += 2) c = mix(text, background, p);
	return c;
}
export const onPrimary = (primary) => (ratio('#ffffff', primary) >= ratio('#16161e', primary) ? '#ffffff' : '#16161e');
