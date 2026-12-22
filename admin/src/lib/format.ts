import { plural as pluralize, type Params, type Plural } from './i18n/format.ts';
import type { Locale } from './i18n/locale.ts';

/** The two words a relative time needs that Intl cannot give ("never", "now"); they come from the catalog. */
export interface Words {
	readonly never: string;
	readonly now: string;
}

const LOG_ZONE = 'America/Sao_Paulo';
const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'];

const STEPS: [Intl.RelativeTimeFormatUnit, number][] = [
	['year', 365 * 24 * 3600_000],
	['month', 30 * 24 * 3600_000],
	['day', 24 * 3600_000],
	['hour', 3600_000],
	['minute', 60_000]
];

function ms(iso: string | null): number | null {
	if (iso === null) return null;
	const t = Date.parse(iso);
	return Number.isNaN(t) ? null : t;
}

/** Date, number, size and duration formatting for one locale. */
export function formatters(locale: Locale, words: Words) {
	const dateTime = new Intl.DateTimeFormat(locale, {
		day: '2-digit',
		month: 'short',
		year: 'numeric',
		hour: '2-digit',
		minute: '2-digit'
	});
	const dateOnly = new Intl.DateTimeFormat(locale, { day: '2-digit', month: 'short', year: 'numeric' });
	const clock = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
	const shortClock = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' });
	const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
	// The audit log's days are Brasília days, like its date filter, wherever the server or the browser is.
	const logDay = new Intl.DateTimeFormat('en-CA', { timeZone: LOG_ZONE });
	const logClock = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', timeZone: LOG_ZONE });
	const logDate = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: LOG_ZONE });
	const logDateYear = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: LOG_ZONE });
	const integer = new Intl.NumberFormat(locale);
	const oneDecimal = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
	const noDecimal = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });

	const formatInt = (n: number) => integer.format(n);
	/** "hoje", "ontem", "12 de dez.": the day of an audit row. */
	const formatLogDay = (iso: string, now = Date.now()): string => {
		const day = logDay.format(Date.parse(iso));
		if (day === logDay.format(now)) return relative.format(0, 'day');
		if (day === logDay.format(now - 24 * 3600_000)) return relative.format(-1, 'day');
		return (day.slice(0, 4) === logDay.format(now).slice(0, 4) ? logDate : logDateYear).format(Date.parse(iso));
	};
	const formatLogClock = (iso: string): string => logClock.format(Date.parse(iso));
	return {
		locale,
		formatDateTime: (iso: string | null) => {
			const t = ms(iso);
			return t === null ? '—' : dateTime.format(t);
		},
		formatDate: (iso: string | null) => {
			const t = ms(iso);
			return t === null ? '—' : dateOnly.format(t);
		},
		formatClock: (t: number | Date) => clock.format(t),
		formatShortClock: (t: number | Date) => shortClock.format(t),
		formatInt,
		formatLogDay,
		formatLogClock,
		/** The clock alone for today, else the day too. */
		formatLogWhen: (iso: string, now = Date.now()) =>
			logDay.format(Date.parse(iso)) === logDay.format(now) ? formatLogClock(iso) : `${formatLogDay(iso, now)}, ${formatLogClock(iso)}`,
		formatBytes: (bytes: number) => {
			let value = bytes;
			let unit = 0;
			while (value >= 1024 && unit < UNITS.length - 1) {
				value /= 1024;
				unit++;
			}
			const digits = unit === 0 || value >= 100 ? noDecimal : oneDecimal;
			return `${digits.format(value)} ${UNITS[unit]}`;
		},
		formatRelative: (iso: string | null, now = Date.now()) => {
			const t = ms(iso);
			if (t === null) return words.never;
			const diff = t - now;
			for (const [unit, size] of STEPS) {
				if (Math.abs(diff) >= size) return relative.format(Math.round(diff / size), unit);
			}
			return words.now;
		},
		/** "3 d 4 h", "5 h 12 min", "8 min": the two largest units of a duration. */
		formatDuration: (msecs: number) => {
			const m = Math.max(0, Math.floor(msecs / 60_000));
			const d = Math.floor(m / 1440);
			const h = Math.floor((m % 1440) / 60);
			const min = m % 60;
			if (d > 0) return h > 0 ? `${d} d ${h} h` : `${d} d`;
			if (h > 0) return min > 0 ? `${h} h ${min} min` : `${h} h`;
			return `${min} min`;
		},
		formatMs: (v: number) => (v < 10 ? `${oneDecimal.format(v)} ms` : `${formatInt(Math.round(v))} ms`),
		plural: (forms: Plural, n: number, params?: Params) => pluralize(locale, forms, n, params)
	};
}

export type Formatters = ReturnType<typeof formatters>;

export function daysUntil(iso: string, now = Date.now()): number {
	const t = ms(iso);
	return t === null ? 0 : Math.floor((t - now) / (24 * 3600_000));
}

export function shortId(id: string): string {
	return id.slice(0, 8);
}

/** Two letters for a person: the first ones of the first and last names ("Marina de Souza Duarte" -> "MD"). */
export function initials(name: string): string {
	const words = name.replace(/^@/, '').split(/[\s._-]+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
	const pick = words.length > 1 ? [words[0], words[words.length - 1]] : words;
	return pick.map((w) => [...w][0]).join('').toUpperCase();
}
