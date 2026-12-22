// The admin keymap (SPEC-ADMIN §6, SPEC-KEYMAP "admin" contexts): a small table-driven resolver. The same table feeds
// the legend, the `?` help and the palette, and the vitest runner holds it to spec/vectors/keymap (`admin.*`).
//
// Keys are Vim notation (`j`, `G`, `<CR>`, `<Space>`, `<C-f>`). `feed()` takes one key at a time and answers with a
// command id, `pending` (an unfinished prefix) or `null` (unbound: the key passes through).

export type AdminContext = 'admin.list' | 'admin.detail' | 'admin.audit';

export interface KeyLike {
	readonly key: string;
	readonly ctrlKey?: boolean;
	readonly metaKey?: boolean;
	readonly altKey?: boolean;
	readonly shiftKey?: boolean;
}

export interface Binding {
	readonly keys: readonly string[];
	readonly command: string;
	readonly args?: Readonly<Record<string, unknown>>;
	readonly contexts: readonly AdminContext[];
}

export interface Resolved {
	readonly command: string | null;
	readonly args?: Record<string, unknown>;
	/** Legend text of the unfinished prefix (`g`, `Space`, `3`). */
	readonly pending?: string;
}

export const CHORD_TIMEOUT_MS = 800;
export const MAX_COUNT = 9999;

const ALL: readonly AdminContext[] = ['admin.list', 'admin.detail', 'admin.audit'];
const LISTS: readonly AdminContext[] = ['admin.list', 'admin.audit'];

export interface GotoSection {
	/** Second key of `g <key>`. */
	readonly key: string;
	/** Id in the nav catalog (`overview`, `users`, ...). */
	readonly id: string;
}

/** The binding table; section jumps come from the nav (one source of truth for letters). */
export function bindings(sections: readonly GotoSection[]): Binding[] {
	const b = (keys: string[], command: string, contexts: readonly AdminContext[] = ALL, args?: Record<string, unknown>): Binding => ({
		keys,
		command,
		contexts,
		...(args ? { args } : {})
	});
	return [
		b(['j'], 'cursor.down', ALL, { n: 1 }),
		b(['k'], 'cursor.up', ALL, { n: 1 }),
		b(['g', 'g'], 'cursor.top'),
		b(['G'], 'cursor.bottom'),
		b(['<C-f>'], 'scroll.page', ALL, { n: 1 }),
		b(['<C-b>'], 'scroll.page', ALL, { n: -1 }),
		b(['/'], 'explorer.filter', LISTS),
		b(['n'], 'explorer.match.next', LISTS),
		b(['N'], 'explorer.match.prev', LISTS),
		b(['<CR>'], 'admin.row.open'),
		b(['<Esc>'], 'admin.back'),
		b(['h'], 'admin.rail.focus'),
		b(['l'], 'admin.content.focus'),
		b(['<Space>', '<Space>'], 'palette.open'),
		b(['<Space>', ';'], 'cmdline.open'),
		b(['f'], 'hints.start'),
		b(['F'], 'hints.start'),
		b(['?'], 'help.open'),
		b([','], 'settings.open'),
		b([RAIL_KEY], 'admin.rail.toggle'),
		...sections.map((s) => b(['g', s.key], 'admin.goto', ALL, { section: s.id })),
		b(['d'], 'admin.row.delete'),
		b(['r'], 'admin.row.reset'),
		b(['e'], 'admin.row.enable'),
		b(['u'], 'admin.row.unlock'),
		b(['y'], 'admin.row.copy'),
		b(['x'], 'admin.audit.export', ['admin.audit']),
		b(['['], 'admin.tab.prev'),
		b([']'], 'admin.tab.next'),
		b(['a'], 'admin.page.add'),
		b(['m'], 'admin.page.more')
	];
}

/** Opens and collapses the menu at the side. Not in SPEC-KEYMAP yet (keymap.vectors.test.ts, PROPOSED). */
export const RAIL_KEY = 'b';

export interface HelpLine {
	/** Key of `keys.help.lines`. */
	readonly id: 'rows' | 'ends' | 'page' | 'matches' | 'panes' | 'tabs' | 'open' | 'back' | 'filter' | 'palette' | 'hints' | 'add' | 'more' | 'reset' | 'enable' | 'delete' | 'copy' | 'export' | 'settings' | 'rail' | 'help';
	readonly commands: readonly string[];
}
/** The `?` sheet, by what a person wants to do: keys that belong together share a line. The page jumps (`g`) are a list of their own. */
export const HELP: readonly { readonly id: 'move' | 'find' | 'act' | 'panel'; readonly lines: readonly HelpLine[] }[] = [
	{
		id: 'move',
		lines: [
			{ id: 'rows', commands: ['cursor.down', 'cursor.up'] },
			{ id: 'ends', commands: ['cursor.top', 'cursor.bottom'] },
			{ id: 'page', commands: ['scroll.page'] },
			{ id: 'panes', commands: ['admin.rail.focus', 'admin.content.focus'] },
			{ id: 'tabs', commands: ['admin.tab.prev', 'admin.tab.next'] }
		]
	},
	{
		id: 'find',
		lines: [
			{ id: 'open', commands: ['admin.row.open'] },
			{ id: 'back', commands: ['admin.back'] },
			{ id: 'filter', commands: ['explorer.filter'] },
			{ id: 'matches', commands: ['explorer.match.next', 'explorer.match.prev'] },
			{ id: 'palette', commands: ['palette.open', 'cmdline.open'] },
			{ id: 'hints', commands: ['hints.start'] }
		]
	},
	{
		id: 'act',
		lines: [
			{ id: 'add', commands: ['admin.page.add'] },
			{ id: 'more', commands: ['admin.page.more'] },
			{ id: 'reset', commands: ['admin.row.reset'] },
			{ id: 'enable', commands: ['admin.row.unlock', 'admin.row.enable'] },
			{ id: 'delete', commands: ['admin.row.delete'] },
			{ id: 'copy', commands: ['admin.row.copy'] },
			{ id: 'export', commands: ['admin.audit.export'] }
		]
	},
	{ id: 'panel', lines: [{ id: 'settings', commands: ['settings.open'] }, { id: 'rail', commands: ['admin.rail.toggle'] }, { id: 'help', commands: ['help.open'] }] }
];

const NAMED: Record<string, string> = { Enter: '<CR>', Escape: '<Esc>', ' ': '<Space>', Tab: '<Tab>', Backspace: '<BS>' };

/** A DOM key event in Vim notation, or null for keys the layer never handles (modifiers alone, chords with Meta/Alt). */
export function toNotation(k: KeyLike): string | null {
	if (k.metaKey || k.altKey) return null;
	const name = NAMED[k.key];
	if (k.ctrlKey) return k.key.length === 1 ? `<C-${k.key.toLowerCase()}>` : null;
	if (name) return name;
	return k.key.length === 1 ? k.key : null;
}

/** How a key sequence is written on screen. */
export function showKeys(keys: readonly string[]): string {
	return keys
		.map((k) => {
			if (k === '<CR>') return 'Enter';
			if (k === '<Esc>') return 'Esc';
			if (k === '<Space>') return 'Space';
			const c = /^<C-(.)>$/.exec(k);
			return c ? `Ctrl-${c[1]}` : k;
		})
		.join(' ');
}

export class AdminKeymap {
	#seq: string[] = [];
	#count = '';
	#at = -Infinity;

	constructor(
		private readonly table: readonly Binding[],
		public context: AdminContext = 'admin.list',
		private readonly now: () => number = Date.now
	) {}

	/** Drop any unfinished prefix or count. */
	reset(): void {
		this.#seq = [];
		this.#count = '';
	}

	get pending(): string | null {
		const text = [this.#count, ...this.#seq.map((k) => showKeys([k]))].filter(Boolean).join(this.#seq.length ? ' ' : '');
		return text || null;
	}

	/** Advance a fake clock-less wait: expire the prefix as the chord timeout does. */
	wait(ms: number): void {
		if (this.#seq.length || this.#count) this.#at -= ms;
		this.#expire();
	}

	#expire(): void {
		if ((this.#seq.length || this.#count) && this.now() - this.#at > CHORD_TIMEOUT_MS) this.reset();
	}

	feed(ev: KeyLike | string): Resolved {
		this.#expire();
		const n = typeof ev === 'string' ? ev : toNotation(ev);
		if (n === null) return { command: null };
		if (n === '<Esc>' && (this.#seq.length || this.#count)) {
			this.reset();
			return { command: null };
		}
		// Counts: 1-9 start one, 0 continues it; only the leader-less start of a sequence.
		if (!this.#seq.length && /^[0-9]$/.test(n) && (n !== '0' || this.#count)) {
			this.#count = String(Math.min(MAX_COUNT, Number(this.#count + n)));
			this.#at = this.now();
			return { command: 'pending', pending: this.#count };
		}
		const seq = [...this.#seq, n];
		const rows = this.table.filter((x) => x.contexts.includes(this.context));
		const exact = rows.find((x) => x.keys.length === seq.length && x.keys.every((k, i) => k === seq[i]));
		if (exact) {
			const count = this.#count ? Number(this.#count) : null;
			this.reset();
			let args = exact.args ? { ...exact.args } : undefined;
			if (count && (exact.command === 'cursor.down' || exact.command === 'cursor.up')) args = { n: count };
			return { command: exact.command, ...(args ? { args } : {}) };
		}
		if (rows.some((x) => x.keys.length > seq.length && seq.every((k, i) => k === x.keys[i]))) {
			this.#seq = seq;
			this.#at = this.now();
			return { command: 'pending', pending: this.pending ?? '' };
		}
		// Unknown continuation: after the leader nothing happens; otherwise the key stands on its own (`g j` = `j`).
		const hadPrefix = this.#seq.length > 0;
		const leader = this.#seq[0] === '<Space>';
		this.reset();
		if (hadPrefix && !leader) return this.feed(n);
		return { command: null };
	}
}
