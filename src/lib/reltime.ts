// Relative times, shared by Início, the book switcher, the explorer
// preview and the hover card: "agora", "há 2 min" in pt-BR (owner
// 2026-12-03), "now", "2 min ago" in English (i18n, 2026-12-04).
// Pure apart from the active locale; the clock is a parameter.

import { fmt } from './i18n/core.svelte.ts';
import tc from './i18n/catalog/common.ts';

/** "agora", "há 5 min", "há 3 h", "ontem", "há 4 dias", "12 nov" (en: "now", "5 min ago", …, "Nov 12"). */
export function relTime(iso: string | null | undefined, now: number = Date.now()): string {
  if (!iso) return '';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const r = tc.reltime;
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 45) return r.now;
  const m = Math.round(s / 60);
  if (m < 60) return fmt(r.minutes, { n: m });
  const h = Math.round(m / 60);
  if (h < 24) return fmt(r.hours, { n: h });
  const d = Math.round(h / 24);
  if (d === 1) return r.yesterday;
  if (d < 14) return fmt(r.days, { n: d });
  const dt = new Date(t);
  const month = tc.date.monthsShort[dt.getMonth()];
  return dt.getFullYear() === new Date(now).getFullYear()
    ? fmt(tc.date.dayMonth, { d: dt.getDate(), month })
    : fmt(tc.date.dayMonthYear, { d: dt.getDate(), month, y: dt.getFullYear() });
}
