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
	/** Help group (key of `keys.groups`). */
	readonly group: 'move' | 'open' | 'go' | 'row' | 'global';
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
	const b = (keys: string[], command: string, group: Binding['group'], contexts: readonly AdminContext[] = ALL, args?: Record<string, unknown>): Binding => ({
		keys,
		command,
		group,
		contexts,
		...(args ? { args } : {})
	});
	return [
		b(['j'], 'cursor.down', 'move', ALL, { n: 1 }),
		b(['k'], 'cursor.up', 'move', ALL, { n: 1 }),
		b(['g', 'g'], 'cursor.top', 'move'),
		b(['G'], 'cursor.bottom', 'move'),
		b(['<C-f>'], 'scroll.page', 'move', ALL, { n: 1 }),
		b(['<C-b>'], 'scroll.page', 'move', ALL, { n: -1 }),
		b(['/'], 'explorer.filter', 'move', LISTS),
		b(['n'], 'explorer.match.next', 'move', LISTS),
		b(['N'], 'explorer.match.prev', 'move', LISTS),
		b(['<CR>'], 'admin.row.open', 'open'),
		b(['<Esc>'], 'admin.back', 'open'),
		b(['h'], 'admin.rail.focus', 'open'),
		b(['l'], 'admin.content.focus', 'open'),
		b(['<Space>', '<Space>'], 'palette.open', 'global'),
		b(['<Space>', ';'], 'cmdline.open', 'global'),
		b(['f'], 'hints.start', 'global'),
		b(['F'], 'hints.start', 'global'),
		b(['?'], 'help.open', 'global'),
		b([','], 'settings.open', 'global'),
		...sections.map((s) => b(['g', s.key], 'admin.goto', 'go', ALL, { section: s.id })),
		b(['d'], 'admin.row.delete', 'row'),
		b(['r'], 'admin.row.reset', 'row'),
		b(['e'], 'admin.row.enable', 'row'),
		b(['u'], 'admin.row.unlock', 'row'),
		b(['y'], 'admin.row.copy', 'row'),
		b(['x'], 'admin.audit.export', 'row', ['admin.audit']),
		b(['['], 'admin.tab.prev', 'go'),
		b([']'], 'admin.tab.next', 'go'),
		b(['a'], 'admin.page.add', 'row'),
		b(['m'], 'admin.page.more', 'row')
	];
}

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
