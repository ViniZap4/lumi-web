import type { IconName } from './components/Icon.svelte';
import type { Bundle } from './i18n/index.ts';

export interface NavItem {
	readonly href: string;
	/** Key of the label in the `nav.items` catalog. */
	readonly id: keyof Bundle['nav']['items'];
	/** Second key of the "g <key>" section jump (SPEC-ADMIN §6, owner decision 9). */
	readonly key: string;
	readonly icon: IconName;
}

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
			{ href: '/federacoes', id: 'federations', key: 'f', icon: 'globe' }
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
			{ href: '/auditoria', id: 'audit', key: 'l', icon: 'shield' }
		]
	}
];

export const NAV: readonly NavItem[] = SECTIONS.flatMap((s) => s.items);

/** Whether a key press belongs to a text field (shortcuts never steal typing). */
export function isTyping(target: EventTarget | null): boolean {
	if (!target || typeof (target as Element).closest !== 'function') return false;
	const el = target as HTMLElement;
	return !!el.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], dialog[open]');
}

export function isCurrent(href: string, pathname: string): boolean {
	return href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);
}
