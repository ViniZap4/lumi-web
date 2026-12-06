// SPEC-KEYMAP conformance for the admin contexts (`admin.list`, `admin.detail`, `admin.audit`):
// spec/vectors/keymap/keymap.cases.json, fed through AdminKeymap. Only cases for the `admin` client run.
// Skips without the spec submodule (the panel can be checked out alone).
import { describe, expect, it } from 'vitest';
import { SECTIONS } from '../nav.ts';
import { AdminKeymap, bindings, type AdminContext } from './keymap.ts';

interface Case {
	id: string;
	context: string;
	keys: string[];
	expect: { command: string | null; args?: Record<string, unknown>; pending?: string };
	clients?: string[];
}
interface Bind {
	contexts: string[];
	keys: string[];
	command: string;
	args?: Record<string, unknown>;
	clients?: string[];
}

const casesFile = import.meta.glob('../../../../../spec/vectors/keymap/keymap.cases.json', { eager: true, import: 'default' });
const bindingsFile = import.meta.glob('../../../../../spec/vectors/keymap/bindings.json', { eager: true, import: 'default' });
const doc = Object.values(casesFile)[0] as { cases: Case[] } | undefined;
const bdoc = Object.values(bindingsFile)[0] as { bindings: Bind[] } | undefined;
const cases = (doc?.cases ?? []).filter((c) => c.context.startsWith('admin.') && (!c.clients || c.clients.includes('admin')));
const table = bindings(SECTIONS.flatMap((s) => s.items).map((i) => ({ key: i.key, id: i.id })));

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
		it(c.id, () => {
			const got = run(c);
			expect(got.command).toBe(c.expect.command);
			if (c.expect.args) expect(got.args).toEqual(c.expect.args);
			if (c.expect.pending) expect(got.pending).toBe(c.expect.pending);
		});
	}
});

describe.skipIf(!bdoc)('bindings.json (admin rows)', () => {
	const rows = (bdoc?.bindings ?? []).filter((b) => b.contexts.some((c) => c.startsWith('admin.')));
	it('matches the table the panel ships, row for row', () => {
		const key = (ctx: string, keys: string[], command: string, args?: unknown) => `${ctx}|${keys.join(' ')}|${command}|${JSON.stringify(args ?? null)}`;
		const spec = new Set(rows.flatMap((r) => r.contexts.map((c) => key(c, r.keys, r.command, r.args))));
		const mine = new Set(table.flatMap((r) => r.contexts.map((c) => key(c, [...r.keys], r.command, r.args))));
		expect([...mine].filter((k) => !spec.has(k))).toEqual([]);
		expect([...spec].filter((k) => !mine.has(k))).toEqual([]);
	});
	it('runs only on the admin client', () => {
		for (const r of rows) expect(r.clients).toEqual(['admin']);
	});
});
