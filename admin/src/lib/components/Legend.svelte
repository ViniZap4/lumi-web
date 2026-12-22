<script module lang="ts">
	/** The pill that opens the line, while the keys do something other than move about the page. */
	export type LegendMode = { label: string; tone?: 'filter' | 'sure' | 'keys' };
</script>

<script lang="ts">
	import type { LegendItem } from '#lib/keys/legend.ts';

	type Props = {
		items: readonly LegendItem[];
		/** Always shown, at the end: the way to the whole list. */
		more: LegendItem;
		label: string;
		mode?: LegendMode;
		notice?: string;
		/** What the row under the cursor says at length: where an access comes from, a date, an identifier. */
		about?: string;
	};
	let { items, more, label, mode, notice = '', about = '' }: Props = $props();
</script>

<!-- The margin line (the app's CommandLegend): the keys valid right now (SPEC-ADMIN §6). The live region is only for the
     notice. What does not fit wraps out of sight, and `?` stays. -->
<footer class="legend" class:said={!!notice} data-hint-skip aria-label={label}>
	{#if mode}<span class="pill {mode.tone ?? ''}">{mode.label}</span>{/if}
	{#if notice}
		<p class="notice" role="status">{notice}</p>
	{:else}
		<ul>
			{#each items as it (it.keys + it.label)}
				<li><b>{it.keys}</b> <span>{it.label}</span></li>
			{/each}
		</ul>
		<span class="help"><b>{more.keys}</b> <span>{more.label}</span></span>
		{#if about}<p class="about">{about}</p>{/if}
	{/if}
</footer>

<style>
	.legend {
		position: fixed;
		inset: auto 0 0;
		z-index: 30;
		display: flex;
		align-items: center;
		gap: 16px;
		/* Taller only for a row with more to say than the line holds. */
		min-height: var(--line-height);
		padding: 0 19px;
		border-top: 1px solid var(--frame-edge);
		background: var(--plane-sunk);
		font: 11px/1 var(--font-mono);
		letter-spacing: 0;
		color: var(--ink-3);
		white-space: nowrap;
	}
	.pill {
		--m: var(--color-primary);
		flex: none;
		padding: 4px 7px;
		border-radius: 4px;
		background: color-mix(in oklch, var(--m) 15%, transparent);
		color: var(--m);
		font-weight: 700;
		letter-spacing: 0.05em;
		text-transform: uppercase;
	}
	.pill.filter {
		--m: var(--color-accent);
	}
	.pill.sure {
		--m: var(--color-error);
	}
	.pill.keys {
		--m: var(--color-warning);
	}
	ul {
		display: flex;
		flex-wrap: wrap;
		flex: 0 1 auto;
		min-width: 0;
		height: calc(var(--line-height) - 1px);
		gap: 0 16px;
		margin: 0;
		padding: 0;
		overflow: hidden;
		list-style: none;
	}
	li,
	.help {
		display: flex;
		align-items: center;
		gap: 6px;
		height: calc(var(--line-height) - 1px);
	}
	b {
		font-weight: 700;
		color: var(--ink-1);
	}
	.help {
		flex: none;
	}
	.about {
		flex: 1 1 0;
		min-width: 40%;
		margin: 0;
		padding: 3px 0;
		line-height: 1.4;
		text-align: right;
		white-space: normal;
		overflow-wrap: anywhere;
	}
	/* There a row has its "…". */
	@media (max-width: 719px) {
		.about {
			display: none;
		}
	}
	.notice {
		flex: 1;
		margin: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		line-height: 1.4;
		color: var(--ink-1);
	}
	@media (max-width: 899px) {
		.legend {
			bottom: var(--nav-height);
		}
	}
	/* No keys to hint at on a touch screen; what the panel has to say still shows. */
	@media (pointer: coarse) {
		.legend:not(.said) {
			display: none;
		}
	}
</style>
