<script lang="ts">
	// Groups at the provider that fill lumi groups on every sign-in (SPEC-ENTERPRISE §10.4). Shown only with an organization.
	import ConfirmDialog from './ConfirmDialog.svelte';
	import StepUpForm from './StepUpForm.svelte';
	import { fmt } from '#lib/i18n/format.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import type { Preset, ProviderMapping } from '#lib/providers.ts';

	type Props = {
		preset: Preset;
		rows: readonly ProviderMapping[];
		groups: readonly { id: string; name: string; slug: string }[];
	};
	let { preset, rows, groups }: Props = $props();

	const i = i18n();
	const t = $derived(i.t.providers.mapping);
	const uid = $props.id();
	const names = $derived(new Map(groups.map((g) => [g.id, g.name])));
	let value = $state('');
	let group = $state('');
	let invalidField = $state<string | null>(null);
	let target = $state<ProviderMapping | null>(null);
	let removeOpen = $state(false);
	const groupName = (id: string) => names.get(id) ?? t.gone;
</script>

<section class="block" aria-labelledby="{uid}-t">
	<h2 id="{uid}-t">{t.title}</h2>
	<p class="muted">{t.subtitle}</p>
	{#if rows.length > 0}
		<div class="table-card">
			<table class="table">
				<thead>
					<tr>
						<th scope="col">{t.cols.value}</th>
						<th scope="col">{t.cols.claim}</th>
						<th scope="col">{t.cols.group}</th>
						<th scope="col"><span class="sr-only">{t.cols.actions}</span></th>
					</tr>
				</thead>
				<tbody>
					{#each rows as m (m.id)}
						<!-- The page's own `d` deletes the whole provider: a row never falls back to it. -->
						<tr data-copy={m.id} data-own-keys>
							<td class="primary mono value">{m.value}</td>
							<td data-label={t.cols.claim} class="mono">{m.claim}</td>
							<td data-label={t.cols.group}>{groupName(m.groupId)}</td>
							<td class="actions">
								<button class="btn small danger" type="button" data-key="d" data-opens-confirm
									onclick={() => { target = m; removeOpen = true; }}>{t.remove}</button>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{:else}
		<p class="muted">{t.empty}</p>
	{/if}

	{#if groups.length === 0}
		<p>{t.noGroups} <a href="/grupos">{t.newGroup}</a></p>
	{:else}
		<StepUpForm action="?/map" submitLabel={t.add} label={t.add} bind:invalidField onsuccess={() => { value = ''; group = ''; }}>
			<div class="pair">
				<div class="field">
					<label for="{uid}-v">{t.value}</label>
					<input id="{uid}-v" name="value" type="text" class="mono" bind:value required maxlength="512" autocomplete="off" autocapitalize="off"
						spellcheck="false" aria-describedby="{uid}-h" aria-invalid={invalidField === 'value' ? 'true' : undefined} />
				</div>
				<div class="field">
					<label for="{uid}-g">{t.group}</label>
					<select id="{uid}-g" name="group" bind:value={group} required aria-invalid={invalidField === 'group' ? 'true' : undefined}>
						<option value="" disabled>{t.pick}</option>
						{#each groups as g (g.id)}<option value={g.id}>{g.name}</option>{/each}
					</select>
				</div>
			</div>
			<p class="hint" id="{uid}-h">{t.hints[preset]}</p>
		</StepUpForm>
	{/if}
</section>

{#if target}
	<ConfirmDialog bind:open={removeOpen} title={fmt(t.removeTitle, { value: target.value })} action="?/unmap" fields={{ mapping: target.id }}
		confirmLabel={t.remove} danger>
		<p>{fmt(t.removeBody, { group: groupName(target.groupId) })}</p>
	</ConfirmDialog>
{/if}

<style>
	.pair {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(16rem, 100%), 1fr));
		gap: 0 1rem;
	}
	.value {
		overflow-wrap: anywhere;
	}
</style>
