// Instants in the book's zone (port of go/ops projects2_layout.go
// ParseInstant / BookLocation and Ctx.wallNow / Ctx.instant). Go reads
// the IANA database; here Intl does. An instant is epoch milliseconds
// plus the zone it is rendered in.

import { pad2, trimSpace, type PlanCtx } from './core.ts';

export const DefaultTimezone = 'America/Sao_Paulo';

const fmtCache = new Map<string, Intl.DateTimeFormat>();

function fmt(tz: string): Intl.DateTimeFormat | null {
  let f = fmtCache.get(tz);
  if (f) return f;
  try {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return null;
  }
  fmtCache.set(tz, f);
  return f;
}

/** Whether tz names a zone Intl knows. */
export function validTimezone(tz: string): boolean {
  return tz !== '' && fmt(tz) != null;
}

/** The book zone: tz when valid, else America/Sao_Paulo. */
export function bookZone(tz: string | undefined): string {
  return tz && validTimezone(tz) ? tz : DefaultTimezone;
}

interface Wall {
  y: number;
  mo: number;
  d: number;
  h: number;
  mi: number;
  s: number;
}

function wallOf(ms: number, tz: string): Wall {
  const parts = fmt(tz)!.formatToParts(new Date(ms));
  const g = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return { y: g('year'), mo: g('month'), d: g('day'), h: g('hour') % 24, mi: g('minute'), s: g('second') };
}

/** The zone's UTC offset at ms, in seconds. */
export function zoneOffset(ms: number, tz: string): number {
  const w = wallOf(ms, tz);
  const asUTC = Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s);
  return Math.round((asUTC - Math.floor(ms / 1000) * 1000) / 1000);
}

/** An instant: epoch ms, rendered in zone tz. */
export interface Instant {
  ms: number;
  tz: string;
}

const reInstant = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|z|[+-]\d{2}(?::?\d{2})?)?/;

/** ParseInstant: RFC 3339 with a zone (an instant), a wall clock
 *  `YYYY-MM-DDTHH:MM[:SS]` read in tz, or a plain date (midnight in tz).
 *  The result renders in the book zone. */
export function parseInstant(s: string, tz: string): Instant | null {
  const zone = bookZone(tz);
  s = trimSpace(s);
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) return wallToInstant(+m[1], +m[2], +m[3], 0, 0, 0, zone);
  m = reInstant.exec(s);
  if (!m) return null;
  const y = +m[1];
  const mo = +m[2];
  const d = +m[3];
  const h = +m[4];
  const mi = +m[5];
  const sec = m[6] ? +m[6] : 0;
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || sec > 59) return null;
  const z = m[7] ?? '';
  if (z === '') return wallToInstant(y, mo, d, h, mi, sec, zone);
  let off = 0;
  if (z !== 'Z' && z !== 'z') {
    const sign = z[0] === '-' ? -1 : 1;
    const zz = z.slice(1).replace(':', '');
    off = sign * (Number(zz.slice(0, 2)) * 3600 + (zz.length >= 4 ? Number(zz.slice(2, 4)) * 60 : 0));
  }
  const utc = Date.UTC(y, mo - 1, d, h, mi, sec);
  if (new Date(utc).getUTCDate() !== d) return null;
  return { ms: utc - off * 1000, tz: zone };
}

function wallToInstant(y: number, mo: number, d: number, h: number, mi: number, s: number, tz: string): Instant | null {
  const utc = Date.UTC(y, mo - 1, d, h, mi, s);
  if (new Date(utc).getUTCDate() !== d) return null; // 30 Feb and the like
  let ms = utc - zoneOffset(utc, tz) * 1000;
  ms = utc - zoneOffset(ms, tz) * 1000;
  return { ms, tz };
}

/** time.Format(time.RFC3339) in the instant's zone. */
export function formatRFC3339(t: Instant): string {
  const w = wallOf(t.ms, t.tz);
  const off = zoneOffset(t.ms, t.tz);
  let z = 'Z';
  if (off !== 0) {
    const a = Math.abs(off);
    z = (off < 0 ? '-' : '+') + pad2(Math.floor(a / 3600)) + ':' + pad2(Math.floor((a % 3600) / 60));
  }
  return `${String(w.y).padStart(4, '0')}-${pad2(w.mo)}-${pad2(w.d)}T${pad2(w.h)}:${pad2(w.mi)}:${pad2(w.s)}${z}`;
}

/** The wall clock `YYYY-MM-DDTHH:MM:SS` of an instant. */
export function formatWall(t: Instant): string {
  const w = wallOf(t.ms, t.tz);
  return `${String(w.y).padStart(4, '0')}-${pad2(w.mo)}-${pad2(w.d)}T${pad2(w.h)}:${pad2(w.mi)}:${pad2(w.s)}`;
}

const reRFC3339 = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

/** time.Parse(time.RFC3339, s) as epoch ms (null when invalid). */
export function parseRFC3339(s: string): number | null {
  const m = reRFC3339.exec(s);
  if (!m) return null;
  const [y, mo, d, h, mi, sec] = [+m[1], +m[2], +m[3], +m[4], +m[5], +m[6]];
  if (mo < 1 || mo > 12 || d < 1 || h > 23 || mi > 59 || sec > 59) return null;
  const utc = Date.UTC(y, mo - 1, d, h, mi, sec);
  if (new Date(utc).getUTCDate() !== d) return null;
  let off = 0;
  if (m[7] !== 'Z') off = (m[7][0] === '-' ? -1 : 1) * (Number(m[7].slice(1, 3)) * 3600 + Number(m[7].slice(4, 6)) * 60);
  return utc - off * 1000;
}

/** ctx.now as an instant in the book zone (null without a clock). */
export function ctxInstant(ctx: PlanCtx): Instant | null {
  if (trimSpace(ctx.now) === '') return null;
  return parseInstant(ctx.now, ctx.tz);
}

/** ctx.now as the book's wall clock `YYYY-MM-DDTHH:MM:SS` ('' without one). */
export function ctxWallNow(ctx: PlanCtx): string {
  const t = ctxInstant(ctx);
  return t ? formatWall(t) : '';
}
