<script module lang="ts">
	export type LegendItem = { keys: string; label: string };
	/** The pill that opens the line: where you are, or what the keys are doing right now. */
	export type LegendMode = { label: string; tone?: 'filter' | 'sure' | 'keys' };
</script>

<script lang="ts">
	type Props = {
		items: readonly LegendItem[];
		/** Always shown, at the end: the way to the whole list. */
		more: LegendItem;
		label: string;
		mode?: LegendMode;
		notice?: string;
		/** The server's version while it answers. */
		version?: string | null;
	};
	let { items, more, label, mode, notice = '', version = null }: Props = $props();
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
	{/if}
	{#if version}<span class="version"><i aria-hidden="true"></i>v{version}</span>{/if}
</footer>

<style>
	.legend {
		position: fixed;
		inset: auto 0 0;
		z-index: 30;
		display: flex;
		align-items: center;
		gap: 16px;
		height: var(--line-height);
		padding: 0 10px;
		border-top: 1px solid var(--hairline);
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
		height: 100%;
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
		height: 100%;
	}
	b {
		font-weight: 700;
		color: var(--ink-1);
	}
	.notice {
		flex: 1;
		margin: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		line-height: 1.4;
		color: var(--ink-1);
	}
	.version {
		display: flex;
		align-items: center;
		gap: 7px;
		margin-left: auto;
	}
	.version i {
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: var(--color-success);
	}
	@media (max-width: 899px) {
		.legend {
			bottom: var(--nav-height);
		}
		.version {
			display: none;
		}
	}
	/* No keys to hint at on a touch screen; what the panel has to say still shows. */
	@media (pointer: coarse) {
		.legend:not(.said) {
			display: none;
		}
	}
</style>
