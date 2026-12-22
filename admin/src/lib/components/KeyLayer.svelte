<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import { navigating, page } from '$app/state';
	import HelpSheet from './HelpSheet.svelte';
	import HintOverlay, { type Hint } from './HintOverlay.svelte';
	import KeyConfirm from './KeyConfirm.svelte';
	import Legend, { type LegendItem, type LegendMode } from './Legend.svelte';
	import Palette, { type PaletteItem } from './Palette.svelte';
	import { fmt } from '#lib/i18n/format.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import {
		PAGE_KEYS,
		actionLetters,
		clearFilter,
		contextOf,
		copyValue,
		cursorRow,
		filterRows,
		findAction,
		moveIndex,
		parentPath,
		rowKind,
		rowSubject,
		rowsOf,
		searchInput,
		setCursor,
		textOf
	} from '#lib/keys/dom.ts';
	import { collectHintTargets, filterHints, hintLabels } from '#lib/keys/hints.ts';
	import { AdminKeymap, bindings, showKeys, type Binding } from '#lib/keys/keymap.ts';
	import { GOTO, NAV, areaOf, currentItem, isTyping, nextTab, tabsOf } from '#lib/nav.ts';
	import { toast } from '#lib/toast.svelte.ts';
	import { ui } from '#lib/ui.svelte.ts';

	// The keyboard layer (SPEC-ADMIN §6): one window listener, one keymap, DOM-driven rows and actions. It never
	// submits anything itself: an action key finds a control the page marked (`data-key`) and either clicks it to open
	// the page's own confirm dialog or asks first in KeyConfirm; only then does the control run.

	const L = i18n();
	const t = $derived(L.t);
	const k = $derived(L.t.keys);

	const table = bindings(GOTO);
	const km = new AdminKeymap(table);
	const ctx = $derived(contextOf(page.url.pathname));
	$effect(() => {
		km.context = ctx;
		km.reset();
		pending = null;
	});

	let pending = $state<string | null>(null);
	let helpOpen = $state(false);
	let hintState = $state<{ mode: 'click' | 'focus'; targets: HTMLElement[]; labels: string[]; typed: string; rects: { top: number; left: number }[] } | null>(null);
	let filter = $state<{ q: string; shown: number; total: number } | null>(null);
	let filterInput: HTMLInputElement | undefined = $state();
	let confirmReq = $state<{ action: string; subject: string; el: HTMLElement; row: HTMLElement | null } | null>(null);
	let confirmOpen = $state(false);
	let notice = $state('');
	let noticeTimer: ReturnType<typeof setTimeout> | undefined;
	/** The action keys of this screen, each with what its control says. */
	let letters = $state<{ key: string; label: string }[]>([]);
	let hasRows = $state(false);

	const reduceMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
	const labelOf = (b: Binding): string => (b.command === 'admin.goto' ? `${k.cmd['admin.goto']} ${t.nav.items[b.args?.section as keyof typeof t.nav.items]}` : k.cmd[b.command as keyof typeof k.cmd]);
	const tabs = $derived(tabsOf(page.url.pathname, page.data.features));
	const visible = $derived(table.filter((b) => b.contexts.includes(ctx)));

	function say(text: string) {
		notice = text;
		clearTimeout(noticeTimer);
		noticeTimer = setTimeout(() => (notice = ''), 2800);
	}

	/** Where the cursor is, so a row that goes away (revoked, removed) leaves it on a neighbour of the same kind. */
	let at: number | null = null;
	let kind: string | null = null;
	/**
	 * The row under the cursor went away and no neighbour is like it: a repeated `d` must not reach a group's access or
	 * the page's own delete. Row keys then see this empty row, until the person moves.
	 */
	let lost: HTMLElement | null = null;
	/** The lamp under the cursor's row: it glides along a list and simply appears when it lands somewhere else. */
	let litIn: Element | null = null;
	function light(row: HTMLElement | null) {
		const lamp = document.querySelector<HTMLElement>('#conteudo > .lamp');
		const main = lamp?.parentElement;
		if (!lamp || !main) return;
		if (!row) {
			litIn = null;
			return void lamp.removeAttribute('data-on');
		}
		const list = row.parentElement;
		const [r, m] = [row.getBoundingClientRect(), main.getBoundingClientRect()];
		const top = offsetIn(row, main);
		lamp.dataset.on = list === litIn ? 'glide' : 'jump';
		litIn = list;
		const box = row.closest<HTMLElement>('.table-scroll')?.getBoundingClientRect() ?? r;
		lamp.style.width = `${box.width}px`;
		lamp.style.height = `${row.offsetHeight}px`;
		lamp.style.transform = `translate(${box.left - m.left}px, ${top}px)`;
	}
	/** Layout position, whatever an entrance animation is doing to the page. */
	function offsetIn(el: HTMLElement, main: HTMLElement): number {
		let y = 0;
		for (let n: HTMLElement | null = el; n && n !== main; n = n.offsetParent as HTMLElement | null) y += n.offsetTop;
		return y;
	}
	function refresh() {
		const rows = rowsOf();
		if (at !== null && !cursorRow()) {
			const next = kind === null ? rows[Math.min(at, rows.length - 1)] : [rows[at], rows[at - 1]].find((r) => r && rowKind(r) === kind);
			setCursor(document, next ?? null);
			if (!next && kind !== null) {
				lost = document.createElement('tr');
				at = null;
			}
		}
		const row = cursorRow() ?? lost;
		if (row && row !== lost) {
			at = rows.indexOf(row);
			kind = rowKind(row);
			lost = null;
		}
		light(cursorRow());
		hasRows = rows.length > 0;
		letters = actionLetters(document, row).map((key) => {
			const el = findAction(document, (PAGE_KEYS as readonly string[]).includes(key) ? null : row, key)?.el;
			return { key, label: el?.dataset.legend ?? textOf(el) };
		});
	}
	/** A list opens with the cursor on its first row; a detail page opens on the page itself, whose keys come first. */
	function start() {
		at = ctx === 'admin.detail' ? null : 0;
		kind = lost = null;
		refresh();
	}
	onMount(() => {
		start();
		const main = document.getElementById('conteudo');
		let frame = 0;
		const obs = new MutationObserver(() => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(refresh);
		});
		// `open`: a folded list of rows opened or closed.
		if (main) obs.observe(main, { childList: true, subtree: true, attributeFilter: ['open'] });
		const size = typeof ResizeObserver === 'function' ? new ResizeObserver(() => light(cursorRow())) : null;
		if (main) size?.observe(main);
		return () => {
			size?.disconnect();
			obs.disconnect();
			cancelAnimationFrame(frame);
			clearTimeout(noticeTimer);
		};
	});
	afterNavigate(() => {
		setCursor(document, null);
		clearFilter(document);
		filter = null;
		hintState = null;
		void tick().then(start);
	});

	// ---- cursor ----
	function land(row: HTMLElement | undefined) {
		if (!row) return;
		setCursor(document, row);
		row.scrollIntoView({ block: 'nearest', behavior: reduceMotion() ? 'auto' : 'smooth' });
		refresh();
	}
	/** The last row went away: moving gives the keys back to the page. */
	function release() {
		if (!lost) return;
		lost = kind = null;
		refresh();
	}
	/** Row keys rest while the row is gone; with no other row there is none to pick. */
	const gone = () => (rowsOf().length ? k.notice.pickRow : k.notice.rowGone);
	function move(delta: number) {
		const rail = railLinks();
		const on = rail.indexOf(document.activeElement as HTMLElement);
		if (on >= 0) return rail[moveIndex(on, delta, rail.length)].focus();
		const rows = rowsOf();
		if (!rows.length) release();
		if (!rows.length) return void window.scrollBy({ top: delta * 48, behavior: 'auto' });
		const cur = cursorRow();
		const from = cur ? rows.indexOf(cur) : null;
		land(rows[moveIndex(from === -1 ? null : from, delta, rows.length)]);
	}
	function edge(end: boolean) {
		const rows = rowsOf();
		if (!rows.length) release();
		if (!rows.length) return void window.scrollTo({ top: end ? document.body.scrollHeight : 0, behavior: reduceMotion() ? 'auto' : 'smooth' });
		land(end ? rows[rows.length - 1] : rows[0]);
	}
	function step(dir: 1 | -1) {
		const rows = rowsOf();
		if (!rows.length) return say(k.notice.noRows);
		const cur = cursorRow();
		const i = cur ? rows.indexOf(cur) : -1;
		land(rows[(i + dir + rows.length) % rows.length]);
	}

	// ---- filter ----
	function openFilter() {
		const server = searchInput();
		if (server) {
			server.focus();
			server.select();
			return;
		}
		if (!rowsOf().length && !filter) return say(k.notice.noRows);
		filter = filter ?? { q: '', shown: rowsOf().length, total: rowsOf().length };
		void tick().then(() => filterInput?.focus());
	}
	function closeFilter(clear: boolean) {
		if (clear) {
			clearFilter(document);
			filter = null;
			land(rowsOf()[0]);
		} else {
			land(rowsOf()[0]);
			if (filter && !filter.q) filter = null;
		}
		filterInput?.blur();
		refresh();
	}

	// ---- actions (always behind a confirm) ----
	let before: HTMLElement | null = null;
	function ask(el: HTMLElement) {
		before = document.activeElement as HTMLElement | null;
		const row = el.closest<HTMLElement>('tbody tr');
		confirmReq = { action: textOf(el), subject: rowSubject(row), el, row };
		confirmOpen = true;
	}
	/** The dialog goes away as it closes and cannot give the focus back itself. */
	async function restore() {
		await tick();
		if (document.activeElement === document.body) (before?.isConnected ? before : document.getElementById('conteudo'))?.focus({ preventScroll: true });
	}
	function unasked() {
		confirmReq = null;
		restore();
	}
	function confirmedAsk() {
		const req = confirmReq;
		confirmReq = null;
		if (!req) return;
		if (req.el.isConnected) {
			sure = req.el;
			req.el.click();
			sure = null;
		} else {
			// The list refreshed under the dialog: a click on what is gone would do nothing, and say nothing.
			refresh();
			say(req.row && !req.row.isConnected ? gone() : fmt(k.notice.none, { action: req.action }));
		}
		// Before the answer arrives, so a refusal leaves the focus here too.
		restore();
	}
	/** The control the person has just confirmed: its next click goes through. */
	let sure: HTMLElement | null = null;
	/** `data-confirm="tap"`: a tap or click asks the same as the key. Without the layer the form still works on its own. */
	function onclickcapture(e: MouseEvent) {
		const el = (e.target as Element | null)?.closest?.<HTMLElement>('[data-confirm="tap"]');
		if (!el || el === sure) return;
		e.preventDefault();
		e.stopPropagation();
		// Safari does not focus a clicked button.
		el.focus({ preventScroll: true });
		ask(el);
	}
	/** Row or page action by letter. Control kinds: asks first (`data-confirm`), opens the page's dialog, or is read-only. */
	function act(letter: string, name: string, onPage = false) {
		// A row may have gone since the last frame: settle the cursor first, or this key would reach the page.
		refresh();
		const row = onPage ? null : (cursorRow() ?? lost);
		const found = findAction(document, row, letter);
		if (!found) return say(row && row === lost ? gone() : fmt(k.notice.none, { action: name }));
		// The dialog gives the focus back to where it was: make that the page, not the document body.
		if (document.activeElement === document.body) document.getElementById('conteudo')?.focus({ preventScroll: true });
		if (found.mode === 'confirm') ask(found.el);
		else found.el.click();
	}
	async function copyId() {
		const v = copyValue(cursorRow(), page.url.pathname);
		if (!v) return say(k.notice.noRows);
		try {
			await navigator.clipboard.writeText(v);
			say(k.notice.copied);
		} catch {
			toast(k.notice.copyFailed, 'warn');
		}
	}

	// ---- hints ----
	function startHints(mode: 'click' | 'focus') {
		const targets = collectHintTargets();
		if (!targets.length) return say(k.hints.none);
		hintState = {
			mode,
			targets,
			labels: hintLabels(targets.length),
			typed: '',
			rects: targets.map((el) => {
				const r = el.getBoundingClientRect();
				return { top: Math.max(0, r.top), left: Math.max(0, r.left) };
			})
		};
	}
	function pickHint(i: number) {
		const h = hintState;
		hintState = null;
		const el = h?.targets[i];
		if (!el) return;
		if (h.mode === 'focus' || el instanceof HTMLInputElement || el instanceof HTMLSelectElement) return void el.focus();
		if (el.hasAttribute('data-confirm')) return ask(el);
		el.click();
	}
	function hintKey(e: KeyboardEvent) {
		const h = hintState;
		if (!h) return;
		if (e.ctrlKey || e.metaKey || e.altKey) return;
		e.preventDefault();
		e.stopPropagation();
		if (e.key === 'Escape') return void (hintState = null);
		if (e.key === 'Backspace') return void (h.typed = h.typed.slice(0, -1));
		if (e.key.length !== 1) return;
		const typed = h.typed + e.key.toLowerCase();
		const { live, hit } = filterHints(h.labels, typed);
		if (!live.length) return void (hintState = null);
		if (hit !== null && live.length === 1) return pickHint(hit);
		h.typed = typed;
	}

	// ---- appearance and account ----
	function openSettings() {
		const box = Array.from(document.querySelectorAll<HTMLDetailsElement>('details.look')).find((d) => d.offsetParent !== null);
		if (!box) return;
		box.open = true;
		box.querySelector<HTMLSelectElement>('select[name="tema"]')?.focus();
	}

	function back() {
		if (filter) return closeFilter(true);
		const up = parentPath(page.url.pathname);
		if (up) return void goto(up);
		if (cursorRow()) {
			setCursor(document, null);
			at = kind = null;
			refresh();
		}
	}
	function openRow() {
		const row = cursorRow();
		const link = row?.querySelector<HTMLElement>('[data-open]') ?? row?.querySelector<HTMLElement>('a[href], summary');
		if (link) link.click();
		else say(lost ? gone() : k.notice.noRows);
	}
	const railLinks = () => Array.from(document.querySelectorAll<HTMLElement>('.rail nav a, .bottom a')).filter((a) => a.offsetParent !== null);
	function focusRail() {
		const rail = railLinks();
		(rail.find((a) => a.hasAttribute('aria-current')) ?? rail[0])?.focus();
	}
	function tab(dir: 1 | -1) {
		// A second press counts from where the first one is heading.
		const to = nextTab(navigating.to?.url.pathname ?? page.url.pathname, dir, page.data.features);
		if (to) void goto(to.href);
		else say(k.notice.oneTab);
	}

	function run(command: string, args: Record<string, unknown> | undefined, key: string) {
		const n = typeof args?.n === 'number' ? args.n : 1;
		switch (command) {
			case 'cursor.down': return move(n);
			case 'cursor.up': return move(-n);
			case 'cursor.top': return edge(false);
			case 'cursor.bottom': return edge(true);
			case 'scroll.page': return void window.scrollBy({ top: n * window.innerHeight * 0.85, behavior: reduceMotion() ? 'auto' : 'smooth' });
			case 'explorer.filter': return openFilter();
			case 'explorer.match.next': return step(1);
			case 'explorer.match.prev': return step(-1);
			case 'admin.row.open': return openRow();
			case 'admin.back': return back();
			case 'admin.rail.focus': return focusRail();
			case 'admin.content.focus': return void document.getElementById('conteudo')?.focus();
			case 'admin.goto': {
				const to = NAV.find((x) => x.id === args?.section);
				if (to && currentItem(page.url.pathname)?.id !== to.id) void goto(to.href);
				return;
			}
			case 'palette.open':
			case 'cmdline.open': return void (ui.palette = true);
			case 'hints.start': return startHints(key === 'F' ? 'focus' : 'click');
			case 'help.open': return void (helpOpen = true);
			case 'settings.open': return openSettings();
			case 'admin.row.delete': return act('d', k.cmd['admin.row.delete']);
			case 'admin.row.reset': return act('r', k.cmd['admin.row.reset']);
			case 'admin.row.enable': return act('e', k.cmd['admin.row.enable']);
			case 'admin.row.unlock': return act('u', k.cmd['admin.row.unlock']);
			case 'admin.audit.export': return act('x', k.cmd['admin.audit.export']);
			case 'admin.tab.prev': return tab(-1);
			case 'admin.tab.next': return tab(1);
			// The page's own keys, wherever the row cursor is.
			case 'admin.page.add': return act('a', k.cmd['admin.page.add'], true);
			case 'admin.page.more': return act('m', k.cmd['admin.page.more'], true);
			case 'admin.row.copy': return void copyId();
		}
	}

	const leavesField = (target: EventTarget | null) =>
		target instanceof HTMLElement && !!target.closest('#conteudo') && !target.closest('dialog') && target.matches('input, select, textarea');
	function onkeydown(e: KeyboardEvent) {
		if (hintState) return hintKey(e);
		if (e.defaultPrevented) return;
		// Esc leaves a page field for the page, so the keys work again without a mouse; dialogs keep their own Esc.
		if (e.key === 'Escape' && leavesField(e.target)) {
			e.preventDefault();
			document.getElementById('conteudo')?.focus();
			return;
		}
		if (isTyping(e.target)) return;
		// Enter on a focused link or button keeps its own meaning; the row cursor only answers when nothing else has focus.
		if (e.key === 'Enter' && (e.target as HTMLElement | null)?.closest?.('a[href], button, summary, [role="button"]')) return;
		const r = km.feed(e);
		pending = km.pending;
		if (r.command === null) return;
		e.preventDefault();
		if (r.command === 'pending') return;
		run(r.command, r.args, e.key);
	}

	// ---- derived UI ----
	const gotoItems = $derived(visible.filter((b) => b.command === 'admin.goto'));
	const items = $derived.by((): LegendItem[] => {
		const lg = k.legend;
		if (confirmOpen) return [{ keys: 'y', label: lg.confirm }, { keys: 'n', label: lg.cancel }];
		if (hintState) return [{ keys: 'a-z', label: lg.hintMode }, { keys: 'Esc', label: lg.hintCancel }];
		if (pending === 'g') return gotoItems.map((b) => ({ keys: b.keys[1], label: t.nav.items[b.args?.section as keyof typeof t.nav.items] }));
		if (pending === 'Space') return [{ keys: 'Space', label: lg.palette }];
		const out: LegendItem[] = [];
		if (hasRows) out.push({ keys: 'j k', label: lg.move }, { keys: '/', label: lg.filter }, { keys: 'Enter', label: lg.open });
		for (const l of letters) out.push({ keys: l.key, label: l.label.toLocaleLowerCase(L.locale) });
		out.push({ keys: 'h l', label: lg.panes });
		if (tabs.length > 1) out.push({ keys: '[ ]', label: lg.tabs });
		if (ctx === 'admin.detail') out.push({ keys: 'Esc', label: lg.back });
		out.push({ keys: 'g', label: lg.go }, { keys: 'f', label: lg.hints }, { keys: 'Space Space', label: lg.palette });
		return out;
	});

	const mode = $derived.by((): LegendMode | undefined => {
		const lg = k.legend;
		if (confirmOpen) return { label: lg.modeConfirm, tone: 'sure' };
		if (hintState) return { label: lg.modeHints, tone: 'keys' };
		if (pending) return { label: pending, tone: 'keys' };
		if (ui.palette) return { label: lg.modeCommands, tone: 'filter' };
		if (filter) return { label: lg.modeFilter, tone: 'filter' };
		const area = areaOf(page.url.pathname);
		return area ? { label: t.nav.sections[area.id] } : undefined;
	});

	const paletteItems = $derived.by((): PaletteItem[] => {
		const out: PaletteItem[] = [];
		for (const b of visible) {
			if (b.command === 'palette.open' || b.command === 'cmdline.open' || b.command === 'cursor.down' || b.command === 'cursor.up') continue;
			if (b.keys[0] === 'F' || b.command === 'scroll.page' || b.command === 'admin.row.open' || b.command === 'cursor.top' || b.command === 'cursor.bottom') continue;
			const letter = b.keys[0];
			const rowAction = ['admin.row.delete', 'admin.row.reset', 'admin.row.enable', 'admin.row.unlock', 'admin.audit.export', 'admin.page.add', 'admin.page.more'].includes(b.command);
			out.push({
				id: `${b.command}:${b.keys.join('')}`,
				label: labelOf(b),
				keys: showKeys(b.keys),
				available: rowAction ? letters.some((l) => l.key === letter) : b.command.startsWith('admin.tab.') ? tabs.length > 1 : b.command === 'admin.goto' ? currentItem(page.url.pathname)?.id !== b.args?.section : true,
				run: () => run(b.command, b.args, b.keys[b.keys.length - 1])
			});
		}
		return out;
	});

	const hints = $derived.by((): Hint[] => {
		const h = hintState;
		if (!h) return [];
		const live = new Set(filterHints(h.labels, h.typed).live);
		return h.labels.map((label, i) => ({ label, live: live.has(i), ...h.rects[i] }));
	});
</script>

<svelte:window {onkeydown} />
<svelte:document {onclickcapture} />

<Legend {items} more={{ keys: '?', label: k.legend.help }} label={k.legend.label} {mode} {notice} version={page.data.version} />

{#if hintState}<HintOverlay {hints} typed={hintState.typed} />{/if}

{#if filter}
	<div class="filterbar" data-hint-skip role="search" aria-label={k.filter.label}>
		<input
			bind:this={filterInput}
			bind:value={filter.q}
			type="text"
			placeholder={k.filter.placeholder}
			aria-label={k.filter.label}
			autocomplete="off"
			spellcheck="false"
			oninput={() => {
				if (!filter) return;
				const c = filterRows(document, filter.q);
				filter.shown = c.shown;
				filter.total = c.total;
				setCursor(document, null);
				at = null;
			}}
			onkeydown={(e) => {
				if (e.key === 'Escape') {
					e.preventDefault();
					closeFilter(true);
				} else if (e.key === 'Enter') {
					e.preventDefault();
					closeFilter(false);
				}
			}}
		/>
		<span class="count" aria-live="polite">{filter.shown ? fmt(k.filter.count, { shown: filter.shown, total: filter.total }) : k.filter.none}</span>
	</div>
{/if}

<HelpSheet bind:open={helpOpen} rows={visible} {labelOf} />
<Palette bind:open={ui.palette} items={paletteItems} />
{#if confirmReq}
	<KeyConfirm
		bind:open={confirmOpen}
		action={confirmReq.action}
		subject={confirmReq.subject}
		onconfirm={confirmedAsk}
		oncancel={unasked}
	/>
{/if}

<style>
	.filterbar {
		position: fixed;
		inset: auto 0 var(--line-height);
		z-index: 31;
		display: flex;
		align-items: center;
		gap: 0.8rem;
		padding: 0.4rem 1rem;
		border-top: 1px solid var(--hairline);
		background: var(--plane-read);
	}
	.filterbar input {
		flex: 1;
		min-height: 32px;
		padding: 0 0.6rem;
		border: 1px solid var(--hairline);
		border-radius: var(--radius);
		background: var(--plane-sunk);
		color: var(--ink-1);
		font: inherit;
	}
	.filterbar input:focus-visible {
		outline: none;
		box-shadow: var(--focus-ring);
	}
	.count {
		font-size: 0.78rem;
		color: var(--ink-3);
	}
	@media (max-width: 899px) {
		.filterbar {
			bottom: calc(var(--nav-height) + var(--line-height));
		}
	}
</style>
