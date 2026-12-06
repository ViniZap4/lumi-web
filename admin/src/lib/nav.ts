import type { IconName } from './components/Icon.svelte';
import type { Bundle } from './i18n/index.ts';

export interface NavItem {
	readonly href: string;
	/** Key of the label in the `nav.items` catalog. */
	readonly id: keyof Bundle['nav']['items'];
	/** Second key of the "g <key>" shortcut. */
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
		items: [{ href: '/', id: 'overview', key: 'i', icon: 'home' }]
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
			{ href: '/cofres', id: 'vaults', key: 'c', icon: 'vault' },
			{ href: '/convites', id: 'invites', key: 'v', icon: 'mail' },
			{ href: '/federacoes', id: 'federations', key: 'f', icon: 'globe' }
		]
	},
	{
		id: 'server',
		items: [
			{ href: '/tokens', id: 'tokens', key: 't', icon: 'key' },
			{ href: '/auditoria', id: 'audit', key: 'a', icon: 'shield' }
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

/**
 * "g" then a letter, within a second, like the lumi client's leader keys. Returns the href to visit, or null.
 * Stateful: feed it every keydown.
 */
export class GoShortcut {
	#armedAt = -Infinity;
	constructor(
		readonly items: readonly NavItem[] = NAV,
		readonly windowMs = 1000,
		readonly now: () => number = Date.now
	) {}

	press(key: string, mods: { ctrl?: boolean; meta?: boolean; alt?: boolean } = {}): string | null {
		if (mods.ctrl || mods.meta || mods.alt) {
			this.#armedAt = -Infinity;
			return null;
		}
		const t = this.now();
		if (t - this.#armedAt <= this.windowMs) {
			this.#armedAt = -Infinity;
			return this.items.find((i) => i.key === key.toLowerCase())?.href ?? null;
		}
		if (key === 'g') this.#armedAt = t;
		return null;
	}
}

export function isCurrent(href: string, pathname: string): boolean {
	return href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);
}
