<script lang="ts" module>
	export interface RowAction {
		readonly label: string;
		/** The letter that runs it on the row under the cursor. */
		readonly key?: string;
		readonly danger?: boolean;
		/** The row already has a control for it (its value): only the phone's list needs it by name. */
		readonly inValue?: boolean;
		/** Opens the page's own dialog. */
		readonly run: () => void;
	}
</script>

<script lang="ts">
	// One row of a panel (see Rows). Its actions show on the row under the cursor or the pointer, and behind "…" where
	// there is neither. A row that opens something ends in an arrow; one that does not has none.
	import type { Snippet } from 'svelte';
	import type { HTMLAttributes } from 'svelte/elements';
	import Icon from './Icon.svelte';
	import MoreMenu from './MoreMenu.svelte';
	import { rowsContext } from './Rows.svelte';

	type Props = Omit<HTMLAttributes<HTMLTableRowElement>, 'children' | 'class' | 'onclick'> & {
		/** What the row is called, on top of its "…" list. */
		label?: string;
		/** What its titles say, for who has no hover: in the "…" list of a phone, and on the margin line for the row the keys are on. */
		about?: string;
		when?: Snippet;
		icon?: Snippet;
		children: Snippet;
		value?: Snippet;
		why?: Snippet;
		/** Always on show, unlike `actions`. */
		end?: Snippet;
		actions?: readonly RowAction[];
		/** The whole row leads where its main link does. */
		opens?: boolean;
	};
	let { label = '', about = '', when, icon, children, value, why, end, actions = [], opens = false, ...rest }: Props = $props();

	const rows = rowsContext();
	const more = $derived(about || undefined);
	const dots = $derived(rows.compact && (actions.length > 0 || about !== ''));
	const shown = $derived(actions.filter((a) => !a.inValue));

	function open(e: MouseEvent & { currentTarget: HTMLElement }) {
		if (e.defaultPrevented || (e.target as Element).closest('a, button, input, select, label, summary, form, dialog')) return;
		// Someone selecting text in the row is not opening it.
		if (window.getSelection()?.toString()) return;
		const row = e.currentTarget;
		(row.querySelector<HTMLElement>('[data-open]') ?? row.querySelector<HTMLElement>('a[href]'))?.click();
	}
</script>

<!-- The link in the row is the control; the click on the rest of it is a larger target for a pointer. Enter is the key layer's. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<tr {...rest} data-about={more} class:opens onclick={opens ? open : undefined}>
	{#if rows.shape === 'log'}<td class="when">{@render when?.()}</td>{/if}
	<td class="primary"><div class="said">{@render icon?.()}<div class="row-name">{@render children()}</div></div></td>
	{#if rows.shape === 'grid'}<td class="value">{@render value?.()}</td><td class="why">{@render why?.()}</td>{/if}
	<td class="end">{#if end || actions.length > 0 || opens || dots}<div class="tail">{@render end?.()}{#each shown as a (a.label)}<button class="btn small ghost act" class:danger={a.danger} type="button" data-key={a.key} data-opens-confirm onclick={a.run}>{a.label}</button>{/each}{#if dots}<MoreMenu row {label} {about} items={actions} />{/if}{#if opens}<Icon name="chevron" size={12} />{/if}</div>{/if}</td>
</tr>
