import type { Bundle } from './i18n/index.ts';

export interface NavItem {
	readonly href: string;
	/** Key of the label in the `nav.items` catalog. */
	readonly id: keyof Bundle['nav']['items'];
	/**
	 * Second key of the "g <key>" section jump (SPEC-ADMIN §6, owner decision 9). Absent for a page that SPEC-KEYMAP has
	 * not allocated a key yet: it is reached from its tab, `[` `]` or hint mode (`f`).
	 */
	readonly key?: string;
	/** A page of a newer server wave: shown only when the server answers its route (see `server/features.ts`). */
	readonly feature?: Feature;
}

/** Server features the rail probes before showing a page. */
export type Feature = 'trust' | 'webhooks' | 'requests';
export type Features = Readonly<Record<Feature, boolean>>;

/** What the top bar says of the server. */
export interface ServerState {
	readonly version: string;
	readonly startedAt: string;
	readonly dbLatencyMs: number;
	/** When it was asked (ms): the time it has been up is told as of then. */
	readonly at: number;
}

/** One entry of the rail; its pages are in the top bar. */
export interface NavSection {
	/** Key of the title in the `nav.sections` catalog. */
	readonly id: keyof Bundle['nav']['sections'];
	readonly icon: 'home' | 'users' | 'book' | 'org' | 'entry' | 'server';
	readonly items: readonly NavItem[];
}

export const SECTIONS: readonly NavSection[] = [
	{ id: 'overview', icon: 'home', items: [{ href: '/', id: 'overview', key: 'd' }] },
	{
		id: 'people',
		icon: 'users',
		items: [
			{ href: '/usuarios', id: 'users', key: 'u' },
			{ href: '/grupos', id: 'groups', key: 'm' },
			{ href: '/sessoes', id: 'sessions', key: 's' }
		]
	},
	{
		id: 'books',
		icon: 'book',
		items: [
			{ href: '/cofres', id: 'vaults', key: 'b' },
			{ href: '/acesso', id: 'access', key: 'x' },
			{ href: '/convites', id: 'invites', key: 'i' }
		]
	},
	{ id: 'organization', icon: 'org', items: [{ href: '/organizacao', id: 'org', key: 'o' }] },
	{
		id: 'entry',
		icon: 'entry',
		items: [
			{ href: '/politicas', id: 'policies', key: 'p' },
			{ href: '/provedores', id: 'providers', key: 'v' },
			// Who signed in with a provider and has no account: no `g` key until SPEC-KEYMAP allocates one.
			{ href: '/pedidos', id: 'requests', feature: 'requests' }
		]
	},
	{
		id: 'server',
		icon: 'server',
		items: [
			{ href: '/auditoria', id: 'audit', key: 'l' },
			{ href: '/federacoes', id: 'federations', key: 'f' },
			// Federation v2 org trust (SPEC-ENTERPRISE §14, E6) and outbound webhooks (SPEC-EVENTS §11): no `g` key until
			// SPEC-KEYMAP allocates one; `[` and `]` reach them.
			{ href: '/federacoes/confianca', id: 'trust', feature: 'trust' },
			{ href: '/webhooks', id: 'webhooks', feature: 'webhooks' },
			{ href: '/tokens', id: 'tokens', key: 't' }
		]
	}
];

export const NAV: readonly NavItem[] = SECTIONS.flatMap((s) => s.items);

/** The `g <key>` section jumps (SPEC-KEYMAP §4.6, §4.14): only the pages with an allocated key. */
export const GOTO: readonly { key: string; id: NavItem['id'] }[] = NAV.flatMap((n) => (n.key ? [{ key: n.key, id: n.id }] : []));

/** Whether the rail shows an item: always, unless it belongs to a feature this server lacks. */
export function shown(item: NavItem, features: Features | null | undefined): boolean {
	return !item.feature || features?.[item.feature] === true;
}

/**
 * The rail item a path belongs to: the longest href that matches, so `/federacoes/confianca` lights its own item and
 * not "Federações" too.
 */
export function currentItem(pathname: string, items: readonly NavItem[] = NAV): NavItem | null {
	let best: NavItem | null = null;
	for (const n of items) if (isCurrent(n.href, pathname) && (!best || n.href.length > best.href.length)) best = n;
	return best;
}

/** The rail entry a path belongs to. */
export function areaOf(pathname: string): NavSection | null {
	const item = currentItem(pathname);
	return item ? (SECTIONS.find((s) => s.items.includes(item)) ?? null) : null;
}

/** The tabs of the entry a path belongs to: its pages on this server. */
export function tabsOf(pathname: string, features: Features | null | undefined): readonly NavItem[] {
	return areaOf(pathname)?.items.filter((n) => shown(n, features)) ?? [];
}

/** Where `[` (-1) and `]` (+1) go, wrapping around; null in an area with a single page. */
export function nextTab(pathname: string, dir: 1 | -1, features: Features | null | undefined): NavItem | null {
	const tabs = tabsOf(pathname, features);
	const item = currentItem(pathname);
	const at = item ? tabs.indexOf(item) : -1;
	if (tabs.length < (at < 0 ? 1 : 2)) return null;
	if (at < 0) return tabs[dir > 0 ? 0 : tabs.length - 1];
	return tabs[(at + dir + tabs.length) % tabs.length];
}

/** Whether a key press belongs to a text field (shortcuts never steal typing). */
export function isTyping(target: EventTarget | null): boolean {
	if (!target || typeof (target as Element).closest !== 'function') return false;
	const el = target as HTMLElement;
	return !!el.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], dialog[open]');
}

export function isCurrent(href: string, pathname: string): boolean {
	return href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);
}
