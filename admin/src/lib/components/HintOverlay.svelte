<script module lang="ts">
	export type Hint = { label: string; top: number; left: number; live: boolean };
</script>

<script lang="ts">
	type Props = { hints: readonly Hint[]; typed: string };
	let { hints, typed }: Props = $props();
</script>

<!-- Labels over what can be reached by keyboard. Purely visual: the layer drives the typing; the page stays inert to AT. -->
<div class="hints" data-hint-skip aria-hidden="true">
	{#each hints as h (h.label)}
		{#if h.live}
			<span class="hint" style:top="{h.top}px" style:left="{h.left}px"><b>{typed}</b>{h.label.slice(typed.length)}</span>
		{/if}
	{/each}
</div>

<style>
	.hints {
		position: fixed;
		inset: 0;
		z-index: 80;
		pointer-events: none;
	}
	.hint {
		position: fixed;
		padding: 0 0.3em;
		border: 1px solid var(--color-warning);
		border-radius: 4px;
		background: var(--color-surface);
		color: var(--color-text);
		font-family: var(--font-mono);
		font-size: 0.72rem;
		font-weight: 700;
		line-height: 1.35;
		text-transform: uppercase;
		box-shadow: var(--shadow-1, 0 1px 4px rgb(0 0 0 / 0.3));
	}
	b {
		color: var(--color-warning);
	}
</style>
