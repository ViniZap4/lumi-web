// Relative times in pt-BR, shared by Início, the books level, the
// explorer preview and the hover card (owner 2026-12-03: every string
// on these surfaces is pt-BR — "agora", "há 2 min", never "2 min ago").
// Pure; the clock is a parameter.

const MONTHS_SHORT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/** "agora", "há 5 min", "há 3 h", "ontem", "há 4 dias", "12 nov". */
export function relTime(iso: string | null | undefined, now: number = Date.now()): string {
  if (!iso) return '';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 45) return 'agora';
  const m = Math.round(s / 60);
  if (m < 60) return `há ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.round(h / 24);
  if (d === 1) return 'ontem';
  if (d < 14) return `há ${d} dias`;
  const dt = new Date(t);
  const base = `${dt.getDate()} ${MONTHS_SHORT[dt.getMonth()]}`;
  return dt.getFullYear() === new Date(now).getFullYear() ? base : `${base} ${dt.getFullYear()}`;
}
