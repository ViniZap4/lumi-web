import type { IconName } from './components/Icon.svelte';
import type { Bundle } from './i18n/index.ts';

export interface NavItem {
	readonly href: string;
	/** Key of the label in the `nav.items` catalog. */
	readonly id: keyof Bundle['nav']['items'];
	/**
	 * Second key of the "g <key>" section jump (SPEC-ADMIN §6, owner decision 9). Absent for a page that SPEC-KEYMAP has
	 * not allocated a key yet: it is reached from the rail, hint mode (`f`) or a link on its parent page.
	 */
	readonly key?: string;
	readonly icon: IconName;
	/** A page of a newer server wave: shown only when the server answers its route (see `server/features.ts`). */
	readonly feature?: Feature;
}

/** Server features the rail probes before showing a page. */
export type Feature = 'trust' | 'webhooks';
export type Features = Readonly<Record<Feature, boolean>>;

export interface NavSection {
	/** Key of the title in the `nav.sections` catalog; none for the first, untitled group. */
	readonly id?: keyof Bundle['nav']['sections'];
	readonly items: readonly NavItem[];
}

export const SECTIONS: readonly NavSection[] = [
	{
		items: [{ href: '/', id: 'overview', key: 'd', icon: 'home' }]
	},
	{
		id: 'accounts',
		items: [
			{ href: '/usuarios', id: 'users', key: 'u', icon: 'users' },
			{ href: '/sessoes', id: 'sessions', key: 's', icon: 'activity' }
		]
	},
	{
		id: 'content',
		items: [
			{ href: '/cofres', id: 'vaults', key: 'b', icon: 'vault' },
			{ href: '/convites', id: 'invites', key: 'i', icon: 'mail' },
			{ href: '/federacoes', id: 'federations', key: 'f', icon: 'globe' },
			// Federation v2 org trust (SPEC-ENTERPRISE §14, E6): no `g` key until SPEC-KEYMAP allocates one.
			{ href: '/federacoes/confianca', id: 'trust', icon: 'shield', feature: 'trust' }
		]
	},
	{
		// Enterprise pages (SPEC-ENTERPRISE §15.3, SPEC-KEYMAP §4.14).
		id: 'organization',
		items: [
			{ href: '/organizacao', id: 'org', key: 'o', icon: 'server' },
			{ href: '/grupos', id: 'groups', key: 'm', icon: 'users' },
			{ href: '/acesso', id: 'access', key: 'x', icon: 'lock' },
			{ href: '/provedores', id: 'providers', key: 'v', icon: 'link' },
			{ href: '/politicas', id: 'policies', key: 'p', icon: 'filter' }
		]
	},
	{
		id: 'server',
		items: [
			{ href: '/tokens', id: 'tokens', key: 't', icon: 'key' },
			// Outbound webhooks (SPEC-EVENTS §11): no `g` key until SPEC-KEYMAP allocates one.
			{ href: '/webhooks', id: 'webhooks', icon: 'plug', feature: 'webhooks' },
			{ href: '/auditoria', id: 'audit', key: 'l', icon: 'shield' }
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

/** Whether a key press belongs to a text field (shortcuts never steal typing). */
export function isTyping(target: EventTarget | null): boolean {
	if (!target || typeof (target as Element).closest !== 'function') return false;
	const el = target as HTMLElement;
	return !!el.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], dialog[open]');
}

export function isCurrent(href: string, pathname: string): boolean {
	return href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);
}
