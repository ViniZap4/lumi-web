<script lang="ts">
	import { page } from '$app/state';
	import ErrorState from '#lib/components/ErrorState.svelte';
	import { i18n } from '#lib/i18n/use.ts';

	const i = i18n();
	const c = $derived(i.t.common);
</script>

<svelte:head>
	<title>{c.brand.errorTitle}</title>
</svelte:head>

<main class="error-page">
	<ErrorState
		status={page.status}
		title={page.status === 404 ? c.error.notFound : page.status === 503 ? c.error.unavailable : c.error.generic}
		message={page.error?.message ?? c.error.unknown}
		retryHref={page.url.pathname}
	>
		<a class="btn primary" href="/">{c.error.back}</a>
	</ErrorState>
</main>

<style>
	.error-page {
		max-width: 40rem;
		margin: 14vh auto;
		padding: 0 1rem;
	}
</style>
