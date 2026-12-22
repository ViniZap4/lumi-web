// SPEC-KEYMAP conformance for the admin contexts (`admin.list`, `admin.detail`, `admin.audit`):
// spec/vectors/keymap/keymap.cases.json, fed through AdminKeymap. Only cases for the `admin` client run.
// Skips without the spec submodule (the panel can be checked out alone).
//
// `change` markers (SPEC-KEYMAP §8.1): a case or row with `change` whose `changes_for` lists `admin` (or, when absent,
// whose `clients` include `admin`) is report-only here: it runs and logs a mismatch, but does not fail, until the wave
// that implements it drops `admin` from `changes_for`. Every other admin case and row gates.
import { describe, expect, it } from 'vitest';
import { GOTO } from '../nav.ts';
import { AdminKeymap, bindings, type AdminContext } from './keymap.ts';

interface Case {
	id: string;
	context: string;
	keys: string[];
	expect: { command: string | null; args?: Record<string, unknown>; pending?: string };
	clients?: string[];
	change?: string;
	changes_for?: string[];
}
interface Bind {
	contexts: string[];
	keys: string[];
	command: string;
	args?: Record<string, unknown>;
	clients?: string[];
	change?: string;
	changes_for?: string[];
}

/** Whether a vector is report-only on the panel (§8.1). */
export function reportOnly(v: { change?: string; changes_for?: string[]; clients?: string[] }): boolean {
	if (!v.change) return false;
	const who = v.changes_for ?? v.clients ?? ['web', 'apple', 'tui', 'admin'];
	return who.includes('admin');
}

const casesFile = import.meta.glob('../../../../../spec/vectors/keymap/keymap.cases.json', { eager: true, import: 'default' });
const bindingsFile = import.meta.glob('../../../../../spec/vectors/keymap/bindings.json', { eager: true, import: 'default' });
const doc = Object.values(casesFile)[0] as { cases: Case[] } | undefined;
const bdoc = Object.values(bindingsFile)[0] as { bindings: Bind[] } | undefined;
const cases = (doc?.cases ?? []).filter((c) => c.context.startsWith('admin.') && (!c.clients || c.clients.includes('admin')));
const table = bindings(GOTO);

function run(c: Case) {
	const km = new AdminKeymap(table, c.context as AdminContext);
	let r = { command: null as string | null } as ReturnType<AdminKeymap['feed']>;
	for (const k of c.keys) r = km.feed(k);
	return r;
}

describe.skipIf(!doc)('keymap vectors (admin)', () => {
	it('has the admin cases', () => {
		expect(cases.length).toBeGreaterThan(100);
	});
	for (const c of cases) {
		if (reportOnly(c)) {
			it(`${c.id} (report-only: ${c.change})`, () => {
				const got = run(c);
				const ok =
					got.command === c.expect.command &&
					(!c.expect.args || JSON.stringify(got.args) === JSON.stringify(c.expect.args)) &&
					(!c.expect.pending || got.pending === c.expect.pending);
				expect(got).toBeDefined();
				if (!ok) console.info(`keymap ${c.id}: report-only mismatch (${c.change})`, got, c.expect);
			});
			continue;
		}
		it(c.id, () => {
			const got = run(c);
			expect(got.command).toBe(c.expect.command);
			if (c.expect.args) expect(got.args).toEqual(c.expect.args);
			if (c.expect.pending) expect(got.pending).toBe(c.expect.pending);
		});
	}
});

/** Shipped ahead of the spec: a row that enters bindings.json leaves this list (the last test says so). */
const PROPOSED = ['admin.rail.toggle'];

describe.skipIf(!bdoc)('bindings.json (admin rows)', () => {
	const all = (bdoc?.bindings ?? []).filter((b) => b.contexts.some((c) => c.startsWith('admin.')));
	// Report-only rows (§8.1) may be absent from the shipped table; the panel may not ship rows the spec lacks.
	const rows = all.filter((b) => !reportOnly(b));
	const pending = all.filter(reportOnly);
	it('matches the table the panel ships, row for row', () => {
		const key = (ctx: string, keys: string[], command: string, args?: unknown) => `${ctx}|${keys.join(' ')}|${command}|${JSON.stringify(args ?? null)}`;
		const spec = new Set(rows.flatMap((r) => r.contexts.map((c) => key(c, r.keys, r.command, r.args))));
		const later = new Set(pending.flatMap((r) => r.contexts.map((c) => key(c, r.keys, r.command, r.args))));
		const mine = new Set(table.filter((r) => !PROPOSED.includes(r.command)).flatMap((r) => r.contexts.map((c) => key(c, [...r.keys], r.command, r.args))));
		expect([...mine].filter((k) => !spec.has(k) && !later.has(k))).toEqual([]);
		expect([...spec].filter((k) => !mine.has(k))).toEqual([]);
	});
	it('has no row of its own that the spec already knows', () => {
		expect(all.filter((r) => PROPOSED.includes(r.command))).toEqual([]);
	});
	it('runs only on the admin client', () => {
		for (const r of all) expect(r.clients).toEqual(['admin']);
	});
	it('gates the enterprise section jumps (SPEC-KEYMAP §4.14)', () => {
		for (const s of ['org', 'groups', 'access', 'providers', 'policies']) {
			const r = all.find((b) => b.command === 'admin.goto' && b.args?.section === s);
			expect(r, s).toBeDefined();
			expect(reportOnly(r!), s).toBe(false);
		}
	});
});

describe('change markers (§8.1)', () => {
	it('reports only what is marked for the panel', () => {
		expect(reportOnly({})).toBe(false);
		expect(reportOnly({ change: 'ENT', clients: ['admin'] })).toBe(true);
		expect(reportOnly({ change: 'ENT', changes_for: ['admin'] })).toBe(true);
		expect(reportOnly({ change: 'PNAV', changes_for: ['tui'] })).toBe(false);
		expect(reportOnly({ change: 'Q7' })).toBe(true);
	});
});
