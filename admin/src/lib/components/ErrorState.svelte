<script lang="ts">
	import type { Snippet } from 'svelte';
	import { i18n } from '#lib/i18n/use.ts';
	import Icon from './Icon.svelte';

	type Props = {
		title: string;
		message?: string;
		/** HTTP status of the failure, shown small; the API being down gets its own banner wording. */
		status?: number;
		/** Where "try again" goes (reloading the same URL keeps the form-less retry working without JavaScript). */
		retryHref?: string;
		children?: Snippet;
	};
	let { title, message, status, retryHref, children }: Props = $props();
	const i = i18n();
</script>

<div class="error-state" role="alert">
	<span class="icon"><Icon name="alert" size={22} /></span>
	{#if status}<p class="status mono">{status}</p>{/if}
	<p class="title">{title}</p>
	{#if message}<p class="desc">{message}</p>{/if}
	<div class="actions">
		{#if retryHref}<a class="btn" href={retryHref}>{i.t.common.action.retry}</a>{/if}
		{@render children?.()}
	</div>
</div>

<style>
	.error-state {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.35rem;
		padding: 2.5rem 1rem;
		text-align: center;
	}
	.icon {
		display: grid;
		place-items: center;
		width: 44px;
		height: 44px;
		margin-bottom: 0.4rem;
		border-radius: 12px;
		background: var(--soft-error);
		color: var(--color-error);
	}
	.status {
		margin: 0;
		font-size: 0.8rem;
		color: var(--color-text-dim);
	}
	.title {
		margin: 0;
		font-weight: 650;
	}
	.desc {
		margin: 0;
		max-width: 52ch;
		color: var(--color-text-dim);
	}
	.actions {
		display: flex;
		gap: 0.5rem;
		margin-top: 0.75rem;
	}
</style>
