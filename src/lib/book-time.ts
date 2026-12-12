// Comment times are floating wall clocks in the book's zone (SPEC-QUADRO-VIVO
// §10.1, SPEC-DATES): `YYYY-MM-DD HH:MM`. The read marker is written in the
// same clock (so "after the marker" compares like with like) and relative
// times read them in that zone, never the device's. A light sibling of
// ops/instant.ts (which lives in the planner chunk). Pure apart from Intl.

import { relTime } from './reltime.ts';

const DEFAULT_ZONE = 'America/Sao_Paulo';
const cache = new Map<string, Intl.DateTimeFormat | null>();

function parts(ms: number, tz: string): number[] {
  const zone = tz || DEFAULT_ZONE;
  let f = cache.get(zone);
  if (f === undefined) {
    try {
      f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    } catch {
      f = null;
    }
    cache.set(zone, f);
  }
  if (!f) return parts(ms, DEFAULT_ZONE);
  const p = f.formatToParts(new Date(ms));
  const g = (t: string) => Number(p.find((x) => x.type === t)?.value ?? 0);
  return [g('year'), g('month'), g('day'), g('hour') % 24, g('minute'), g('second')];
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Now as the book's wall clock, `YYYY-MM-DD HH:MM`. */
export function wallNow(tz: string, now = Date.now()): string {
  const [y, mo, d, h, mi] = parts(now, tz);
  return `${y}-${pad(mo)}-${pad(d)} ${pad(h)}:${pad(mi)}`;
}

/** The instant (epoch ms) of a book wall clock; NaN when it is not one. */
export function wallInstant(wall: string, tz: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/.exec(wall);
  if (!m) return NaN;
  const utc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  const off = (ms: number) => {
    const [y, mo, d, h, mi, s] = parts(ms, tz);
    return Date.UTC(y, mo - 1, d, h, mi, s) - Math.floor(ms / 1000) * 1000;
  };
  let ms = utc - off(utc);
  ms = utc - off(ms);
  return ms;
}

/** "há 2 dias" for a comment's floating time in the book's zone. */
export function when(at: string | undefined, tz: string, now = Date.now()): string {
  const ms = at ? wallInstant(at, tz) : NaN;
  return Number.isFinite(ms) ? relTime(new Date(ms).toISOString(), now) : '';
}
