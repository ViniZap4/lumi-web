// Task status icons (SPEC-PROJECTS §2.1): the icon token of a status maps
// to a line icon on the date set's grid (16 units, stroked in
// currentColor, round caps — DESIGN-LANGUAGE §5, lib/date-icons.ts), and
// the tone token to a theme colour. Rendered markdown carries only
// classes (`md-st-i-<icon>`, `md-st-t-<tone>`); the rules that draw them
// are injected once, on first use, by ensureStatusStyles() — so books
// that only use `[ ]`/`[x]` never pay for them.

/** Icon tokens of the default registry (unknown tokens draw `circle`). */
import t from './i18n/catalog/tasks.ts';
export const STATUS_ICON_PATH: Record<string, string> = {
  circle: 'M13.25 8A5.25 5.25 0 1 1 2.75 8a5.25 5.25 0 0 1 10.5 0z',
  check: 'M3.5 8.4l3 3 6-6.9',
  half: 'M13.25 8A5.25 5.25 0 1 1 2.75 8a5.25 5.25 0 0 1 10.5 0z M8 2.75v10.5 M8 5h2.6 M8 8h5.2 M8 11h2.6',
  cancel: 'M4.25 4.25l7.5 7.5 M11.75 4.25l-7.5 7.5',
  forward: 'M3 4l4 4-4 4 M8.5 4l4 4-4 4',
  calendar: 'M2.75 4.75a1.5 1.5 0 0 1 1.5-1.5h7.5a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5h-7.5a1.5 1.5 0 0 1-1.5-1.5z M5.5 1.75v2.5 M10.5 1.75v2.5 M2.75 6.5h10.5',
  alert: 'M8 2.75v7 M8 12.9v.1',
  question: 'M5.6 5.6a2.4 2.4 0 1 1 3.4 2.2c-.6.3-1 .8-1 1.5v.6 M8 12.9v.1',
  star: 'M8 2.5l1.65 3.4 3.7.5-2.7 2.6.65 3.7L8 10.95 4.7 12.7l.65-3.7-2.7-2.6 3.7-.5z',
  quote: 'M3 9.5h3.25v3.25H3z M3 9.5c0-2.5.9-4.4 3-5.5 M9.75 9.5H13v3.25H9.75z M9.75 9.5c0-2.5.9-4.4 3-5.5',
  info: 'M13.25 8A5.25 5.25 0 1 1 2.75 8a5.25 5.25 0 0 1 10.5 0z M8 7.25v3.5 M8 5.1v.1',
  bookmark: 'M4.25 2.75h7.5v10.5L8 10.5l-3.75 2.75z',
  idea: 'M5.75 11.25c0-1.6-1.75-2.4-1.75-4.5a4 4 0 0 1 8 0c0 2.1-1.75 2.9-1.75 4.5z M6.25 13.5h3.5',
  'thumbs-up': 'M5 7.25v6 M5 7.25l2.4-4.5c.9 0 1.6.7 1.6 1.6v1.9h3.1a1.2 1.2 0 0 1 1.2 1.4l-.8 4.5a1.2 1.2 0 0 1-1.2 1.1H5 M2.75 7.25H5v6H2.75z',
  'thumbs-down': 'M5 8.75v-6 M5 8.75l2.4 4.5c.9 0 1.6-.7 1.6-1.6v-1.9h3.1a1.2 1.2 0 0 0 1.2-1.4l-.8-4.5a1.2 1.2 0 0 0-1.2-1.1H5 M2.75 8.75H5v-6H2.75z',
  pin: 'M8 14s4.25-4 4.25-7.25a4.25 4.25 0 0 0-8.5 0C3.75 10 8 14 8 14z M9.6 6.75a1.6 1.6 0 1 1-3.2 0 1.6 1.6 0 0 1 3.2 0z',
};

export const STATUS_ICONS = Object.keys(STATUS_ICON_PATH);

/** Tone tokens → theme colours. */
export const STATUS_TONE_VAR: Record<string, string> = {
  muted: 'var(--ink-3)',
  primary: 'var(--color-primary)',
  accent: 'var(--color-accent)',
  success: 'var(--ok)',
  warning: 'var(--color-warning)',
  danger: 'var(--color-error)',
  info: 'var(--color-info)',
  secondary: 'var(--color-secondary)',
};

export const STATUS_TONES = Object.keys(STATUS_TONE_VAR);

/** Labels for the settings selects, in the active language (read per access). */
export const STATUS_ICON_LABEL: Record<string, string> = labels(() => t.icons);
export const STATUS_TONE_LABEL: Record<string, string> = labels(() => t.tones);

function labels(src: () => Record<string, string>): Record<string, string> {
  return new Proxy({} as Record<string, string>, {
    get: (_, k) => (typeof k === 'string' ? src()[k] : undefined),
    has: (_, k) => typeof k === 'string' && k in src(),
    ownKeys: () => Reflect.ownKeys(src()),
    getOwnPropertyDescriptor: (_, k) => (typeof k === 'string' && k in src() ? { value: src()[k], enumerable: true, configurable: true } : undefined),
  });
}

const TOKEN = /^[a-z0-9-]{1,32}$/;

/** Class-safe icon token (unknown → circle). */
export function iconToken(icon: string | undefined): string {
  return icon && TOKEN.test(icon) && STATUS_ICON_PATH[icon] ? icon : 'circle';
}

/** Class-safe tone token (unknown → muted). */
export function toneToken(tone: string | undefined): string {
  return tone && STATUS_TONE_VAR[tone] ? tone : 'muted';
}

/** The icon as a data-URI SVG (CSS mask). */
export function iconDataURI(icon: string): string {
  const d = STATUS_ICON_PATH[iconToken(icon)];
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'><path d='${d}' fill='none' stroke='black' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg).replace(/'/g, '%27')}")`;
}

/** Inline SVG markup of an icon (Svelte surfaces: picker, settings, agenda). */
export function iconSVG(icon: string, size = 14): string {
  const d = STATUS_ICON_PATH[iconToken(icon)];
  return `<svg class="st-svg" width="${size}" height="${size}" viewBox="0 0 16 16" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>`;
}

/** The stylesheet text of the status classes. */
export function statusCSS(): string {
  const out: string[] = [];
  for (const k of STATUS_ICONS) out.push(`.md-st-i-${k}{--st-icon:${iconDataURI(k)}}`);
  for (const [k, v] of Object.entries(STATUS_TONE_VAR)) out.push(`.md-st-t-${k}{--st-tone:${v}}`);
  return out.join('\n');
}

let injected = false;

/** Injects the icon/tone rules once (idempotent; no-op without a DOM). */
export function ensureStatusStyles(): void {
  if (injected || typeof document === 'undefined') return;
  injected = true;
  const el = document.createElement('style');
  el.dataset.lumi = 'task-status';
  el.textContent = statusCSS();
  document.head.appendChild(el);
}
