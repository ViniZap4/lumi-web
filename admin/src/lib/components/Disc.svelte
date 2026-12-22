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
<span class="disc {tone ?? ''}" class:square class:off class:big aria-hidden="true">{#if icon}<Icon name={icon} size={big ? 22 : 14} />{:else}{initials(name)}{/if}</span>

<style>
	.disc {
		flex: none;
		display: inline-grid;
		place-items: center;
		width: 24px;
		height: 24px;
		border-radius: 50%;
		background: var(--surface-2);
		color: var(--ink-2);
		font-size: 9.5px;
		font-weight: 650;
		letter-spacing: 0.01em;
		text-transform: uppercase;
	}
	.square {
		border-radius: 7px;
	}
	.big {
		width: 48px;
		height: 48px;
		font-size: 16px;
	}
	.big.square {
		border-radius: 12px;
	}
	.warn {
		background: var(--warn-soft);
		color: var(--color-warning);
	}
	.err {
		background: var(--err-soft);
		color: var(--color-error);
	}
	.off {
		background: none;
		box-shadow: inset 0 0 0 1px var(--hairline);
		color: var(--ink-3);
	}
</style>
