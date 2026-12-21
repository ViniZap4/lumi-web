<script lang="ts">
	import { i18n } from '#lib/i18n/use.ts';

	type Props = { state: string; label?: string };
	let { state, label }: Props = $props();

	const i = i18n();
	const labels: Record<string, string> = $derived(i.t.common.state);
	const tone = $derived(
		state === 'active'
			? 'ok'
			: state === 'locked'
				? 'warn'
				: state === 'disabled' || state === 'severed'
					? 'alert'
					: 'neutral'
	);
</script>

<span class="pill {tone}">{label ?? labels[state] ?? state}</span>

<style>
	/* A word, not a badge: the tone only repeats what the word says. */
	.pill {
		font-size: 12px;
		font-weight: 400;
		white-space: nowrap;
		color: var(--color-text-dim);
	}
	.ok {
		color: var(--color-success);
	}
	.warn {
		color: var(--color-warning);
	}
	.alert {
		color: var(--color-error);
	}
</style>
