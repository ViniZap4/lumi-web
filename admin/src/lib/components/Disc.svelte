<script lang="ts">
	import { initials } from '#lib/format.ts';
	import Icon, { type IconName } from './Icon.svelte';

	type Props = {
		/** A person: their initials. */
		name?: string;
		icon?: IconName;
		tone?: 'warn' | 'err';
		/** A thing rather than a person. */
		square?: boolean;
		/** Disabled: an outline, no fill. */
		off?: boolean;
		big?: boolean;
	};
	let { name = '', icon, tone, square = false, off = false, big = false }: Props = $props();
</script>

<!-- Decoration: the name is always beside it in words. -->
<span class="disc {tone ?? ''}" class:square class:off class:big aria-hidden="true">{#if icon}<Icon name={icon} size={big ? 22 : 16} />{:else}{initials(name)}{/if}</span>

<style>
	.disc {
		flex: none;
		display: inline-grid;
		place-items: center;
		width: 24px;
		height: 24px;
		border-radius: 50%;
		color: var(--ink-3);
		font-size: 9.5px;
		font-weight: 650;
		letter-spacing: 0.01em;
		text-transform: uppercase;
	}
	.square {
		border-radius: 7px;
	}
	/* Alone at the head of a page it is a sign; in a row it is only a letter or an icon. */
	.big {
		background: var(--surface-2);
		color: var(--ink-2);
		width: 44px;
		height: 44px;
		font-size: 15px;
	}
	.big.square {
		border-radius: 12px;
	}
	.big.warn {
		background: var(--warn-soft);
	}
	.warn,
	.big.warn {
		color: var(--color-warning);
	}
	.big.err {
		background: var(--err-soft);
	}
	.err,
	.big.err {
		color: var(--color-error);
	}
	.big.off {
		background: none;
		box-shadow: inset 0 0 0 1px var(--hairline);
		color: var(--ink-3);
	}
</style>
