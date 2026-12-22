<script lang="ts">
	import { page } from '$app/state';
	import { i18n } from '#lib/i18n/use.ts';

	type Props = {
		next: string | null;
		/** The query parameter that carries the cursor. */
		param?: string;
		label: string;
		/** A list beside another page: its own address and what it carries, in place of the page's. */
		at?: { path: string; query: string };
	};

	let { next, param = 'apos', label, at }: Props = $props();

	const i = i18n();
	const path = $derived(at?.path ?? page.url.pathname);
	const params = $derived(at ? new URLSearchParams(at.query) : page.url.searchParams);
	const paged = $derived(params.has(param));

	function href(cursor: string | null): string {
		const q = new URLSearchParams([...params]);
		q.delete(param);
		if (cursor !== null) q.set(param, cursor);
		const s = q.toString();
		return s ? `${path}?${s}` : path;
	}
</script>

{#if paged || next !== null}
	<nav class="pager" aria-label={label}>
		{#if paged}
			<a class="btn ghost" href={href(null)}>{i.t.components.pager.first}</a>
		{/if}
		{#if next !== null}
			<a class="btn next" href={href(next)}>{i.t.components.pager.next}</a>
		{/if}
	</nav>
{/if}

<style>
	.pager {
		display: flex;
		justify-content: space-between;
		gap: 0.75rem;
		margin: 0 0 1rem;
	}
	:global(.panel) .pager {
		margin: 0;
		padding: 8px var(--inset) 10px;
	}
	.next {
		margin-left: auto;
	}
</style>
