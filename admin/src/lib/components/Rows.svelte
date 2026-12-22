<script lang="ts" module>
	import { getContext, setContext } from 'svelte';

	/**
	 * `grid`: a thing per row (name, value, why, actions), on columns that line up down the whole page.
	 * `say`: a sentence and what to do about it. `log`: when, who, what happened.
	 */
	export type RowsShape = 'grid' | 'say' | 'log';
	interface RowsContext {
		readonly shape: RowsShape;
		/** No pointer to hover with, or no room: the row's actions are behind its "…" button. */
		readonly compact: boolean;
	}
	const KEY = Symbol('rows');
	export const rowsContext = (): RowsContext => getContext<RowsContext>(KEY);
</script>

<script lang="ts">
	// The rows of a panel. Real tables: the cursor, the row keys and screen readers all read them as such.
	import { type Snippet, onMount } from 'svelte';

	type Props = {
		shape?: RowsShape;
		/** What the columns of a `grid` are, for screen readers: name, value, why, actions. */
		cols?: readonly string[];
		/** What the last column of a `grid` holds, which sets its width; `wide` has room for two actions. */
		end?: 'none' | 'arrow' | 'actions' | 'wide';
		children: Snippet;
	};
	let { shape = 'grid', cols, end = 'none', children }: Props = $props();

	let compact = $state(false);
	setContext<RowsContext>(KEY, {
		get shape() {
			return shape;
		},
		get compact() {
			return compact;
		}
	});
	onMount(() => {
		if (typeof matchMedia !== 'function') return;
		// The same question as the media query that hides the buttons, in theme.css.
		const m = matchMedia('(max-width: 719px), (hover: none)');
		const read = () => (compact = m.matches);
		read();
		m.addEventListener('change', read);
		return () => m.removeEventListener('change', read);
	});
</script>

<table class="rows {shape} end-{end}">
	{#if shape === 'grid'}
		<colgroup><col class="c-name" /><col class="c-value" /><col /><col class="c-end" /></colgroup>
	{/if}
	{#if cols}
		<thead>
			<tr>{#each cols as c, n (n)}<th scope="col"><span class="sr-only">{c}</span></th>{/each}</tr>
		</thead>
	{/if}
	<tbody>{@render children()}</tbody>
</table>
