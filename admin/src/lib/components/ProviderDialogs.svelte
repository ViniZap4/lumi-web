<script lang="ts">
	// Turning a provider on or off and deleting it: the same two confirms on the list and on the provider's page.
	import ConfirmDialog from './ConfirmDialog.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { fmt } from '#lib/i18n/format.ts';
	import { i18n } from '#lib/i18n/use.ts';

	type Props = {
		provider: { id: string; slug: string; name: string; enabled: boolean };
		onlySignIn?: number;
		toggleOpen: boolean;
		deleteOpen: boolean;
	};
	let { provider: p, onlySignIn = 0, toggleOpen = $bindable(), deleteOpen = $bindable() }: Props = $props();

	const i = i18n();
	const t = $derived(i.t.providers);
	const name = $derived(p.name || p.slug);
</script>

{#snippet affected()}
	{#if onlySignIn > 0}<div class="banner warn"><Icon name="alert" /><p>{i.f.plural(t.onlySignIn, onlySignIn)}</p></div>{/if}
{/snippet}

<ConfirmDialog bind:open={toggleOpen} title={fmt(p.enabled ? t.disableTitle : t.enableTitle, { name })} action="?/toggle"
	fields={{ provider: p.id, enabled: String(!p.enabled) }} confirmLabel={p.enabled ? t.disable : t.enable} danger={p.enabled}>
	<p>{p.enabled ? t.disableBody : fmt(t.enableBody, { name })}</p>
	{#if p.enabled}{@render affected()}{/if}
</ConfirmDialog>
<ConfirmDialog bind:open={deleteOpen} title={fmt(t.deleteTitle, { name })} action="?/delete" fields={{ provider: p.id }}
	confirmLabel={t.delete} danger requireText={p.slug}>
	<p>{t.deleteBody}</p>
	{@render affected()}
</ConfirmDialog>
