<script lang="ts">
	// One row of a list with a page beside it. The one whose page is open keeps its tint wherever the cursor is, from
	// the moment it is asked for.
	import type { Snippet } from 'svelte';
	import { navigating, page } from '$app/state';
	import { besideHref } from '#lib/panes.ts';

	type Props = {
		path: string;
		/** What the list is showing, for the page to carry (panes.ts). */
		query?: string;
		id: string;
		/** Nothing works through it any more: a disabled account. */
		off?: boolean;
		/** How deep it is in a tree. */
		level?: number;
		icon?: Snippet;
		children: Snippet;
		value: Snippet;
		valueTitle?: string;
	};
	let { path, query = '', id, off = false, level = 1, icon, children, value, valueTitle }: Props = $props();
	const here = $derived((navigating.to?.url ?? page.url).pathname === path);
</script>

<tr data-copy={id} class:here class:off>
	<td class="primary">
		<a class="row-link" href={besideHref(path, query)} aria-current={here ? 'page' : undefined} style:padding-inline-start="{12 + (level - 1) * 18}px">
			{@render icon?.()}<span class="name">{@render children()}</span>
		</a>
	</td>
	<td class="value" title={valueTitle}>{@render value()}</td>
</tr>

<style>
	td {
		height: 36px;
		padding: 0 12px 0 0;
	}
	.row-link {
		display: flex;
		align-items: center;
		gap: 10px;
		height: 36px;
		color: var(--ink-1);
		font-weight: 550;
		text-decoration: none;
	}
	.name {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.name :global(.sub) {
		font-size: 12px;
		font-weight: 400;
		color: var(--ink-3);
	}
	.off .name {
		color: var(--ink-3);
	}
	.value {
		text-align: right;
		white-space: nowrap;
		color: var(--ink-3);
		font-variant-numeric: tabular-nums;
	}
	tr:hover td,
	.here td {
		background: var(--tint-hover);
	}
	td:first-child {
		border-radius: var(--radius) 0 0 var(--radius);
	}
	td:last-child {
		border-radius: 0 var(--radius) var(--radius) 0;
	}
	@media (max-width: 899px) {
		td,
		.row-link {
			height: 48px;
		}
	}
</style>
