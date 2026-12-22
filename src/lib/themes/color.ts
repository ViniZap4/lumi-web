// The OKLab side of the theme rules (SPEC-THEMES §4.2, §6.2; reference
// spec/go/themes/color.go). Lazy: the entry chunk gets the results only
// (themes/defaults.gen.ts, and the colours kept from the last start).
import { hexToRgb, rgbToHex } from '../prose-palette.ts';

export const toLinear = (u: number): number => (u <= 0.04045 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4);
export const fromLinear = (v: number): number => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
const RAD = Math.PI / 180;

function lab(hex: string): [number, number, number] {
  const [r, g, b] = hexToRgb(hex).map((c) => toLinear(c / 255)) as [number, number, number];
  const x = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const y = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const z = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * x + 0.793617785 * y - 0.0040720468 * z,
    1.9779984951 * x - 2.428592205 * y + 0.4505937099 * z,
    0.0259040371 * x + 0.7827717662 * y - 0.808675766 * z,
  ];
}

export function toLCH(hex: string): [number, number, number] {
  const [l, a, b] = lab(hex);
  return [l, Math.hypot(a, b), Math.atan2(b, a) / RAD];
}

/** Keeps L and hue; chroma goes down until the colour is in sRGB. */
export function fromLCH(l: number, c: number, hue: number): string {
  l = Math.max(0, Math.min(1, l));
  const at = (ch: number): string | null => {
    const a = ch * Math.cos(hue * RAD);
    const b = ch * Math.sin(hue * RAD);
    const x = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const y = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const z = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const v = [4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z, -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z, -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z];
    if (ch > 0 && v.some((u) => u < -0.0001 || u > 1.0001)) return null;
    return rgbToHex(v.map((u) => 255 * fromLinear(Math.max(0, Math.min(1, u)))) as [number, number, number]);
  };
  const whole = at(c);
  if (whole) return whole;
  let lo = 0;
  let hi = c;
  for (let i = 0; i < 24; i++) {
    const m = (lo + hi) / 2;
    if (at(m)) lo = m;
    else hi = m;
  }
  return at(lo)!;
}

/** OKLab distance, 0 to 1. */
export function deltaE(a: string, b: string): number {
  const [x, y] = [lab(a), lab(b)];
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

/** `<tone>-strong`: same hue, more chroma, a clear step deeper, or lighter
 *  when there is no room below (§6.2). A fill: its label has the contrast. */
export function strongOf(base: string): string {
  const [l, c, h] = toLCH(base);
  for (const d of [-0.1, 0.1]) {
    const x = fromLCH(l + d, c * 1.25, h);
    if (deltaE(x, base) >= 0.08) return x;
  }
  return base;
}
