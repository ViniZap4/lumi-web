<script lang="ts">
	// The enterprise part of a book page (SPEC-ENTERPRISE §5–§7, §15.1): the dialogs for its kind
	// and for read-only. People and groups are in BookPeople. Rendered only once the server has an organization. A personal book shows metadata only.
	import type { AdminVault } from '../admin.ts';
	import type { Group } from '../enterprise.ts';
	import { fmt } from '../i18n/format.ts';
	import { i18n } from '../i18n/use.ts';
	import ConfirmDialog from './ConfirmDialog.svelte';
	import Icon from './Icon.svelte';

	type Props = {
		vault: AdminVault;
		groups: Group[];
		/** Opened from the page's "Mais" list. */
		kindOpen?: boolean;
		roOpen?: boolean;
	};
	let { vault, groups, kindOpen = $bindable(false), roOpen = $bindable(false) }: Props = $props();

	const i = i18n();
	const t = $derived(i.t.vaults.detail.access);
	const kinds = $derived(i.t.vaults.kinds);
	const personal = $derived(vault.kind === 'personal');

	let nextKind = $state<'standard' | 'group' | 'org'>('standard');

	$effect.pre(() => {
		if (kindOpen) nextKind = vault.kind === 'group' || vault.kind === 'org' ? vault.kind : 'standard';
	});
</script>

{#if personal}
	<div class="banner" role="note"><Icon name="lock" /><p>{t.personal}</p></div>
{/if}

{#if !personal}
	<ConfirmDialog bind:open={kindOpen} title={fmt(t.kindTitle, { slug: vault.slug })} action="?/kind" confirmLabel={t.kindConfirm}
		ready={nextKind !== vault.kind}>
		<div class="field">
			<label for="bk-kind">{t.kind}</label>
			<select id="bk-kind" name="kind" bind:value={nextKind}>
				<option value="standard">{kinds.standard}</option>
				<option value="group">{kinds.group}</option>
				<option value="org">{kinds.org}</option>
			</select>
		</div>
		{#if nextKind === 'group'}
			<div class="field">
				<label for="bk-group">{t.ownerGroup}</label>
				<select id="bk-group" name="group_id" required>
					{#each groups as g (g.id)}<option value={g.id} selected={vault.group?.id === g.id}>{g.name} ({g.slug})</option>{/each}
				</select>
			</div>
		{/if}
		<p class="hint">{t.kindHint}</p>
	</ConfirmDialog>

	<ConfirmDialog bind:open={roOpen} title={vault.readOnly ? t.readOnlyClear : t.readOnlySet} action="?/readOnly"
		fields={{ read_only: vault.readOnly ? 'false' : 'true' }} confirmLabel={vault.readOnly ? t.readOnlyClear : t.readOnlySet}>
		<p>{vault.readOnly ? t.readOnlyClearBody : t.readOnlySetBody}</p>
	</ConfirmDialog>
{/if}
