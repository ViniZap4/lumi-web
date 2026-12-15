<script lang="ts">
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import { MAX_GROUP_DEPTH, flattenTree } from '#lib/enterprise.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const i = i18n();
	const t = $derived(i.t.groups);
	const f = $derived(i.f);
	const rows = $derived(flattenTree(data.tree));
	let creating = $state(false);
</script>

<svelte:head>
	<title>{t.title} · {i.t.common.brand.pageTitle}</title>
</svelte:head>

<PageHeader eyebrow={t.eyebrow} title={t.title} subtitle={t.subtitle}>
	{#snippet actions()}
		{#if data.hasOrg}
			<button class="btn primary" type="button" onclick={() => (creating = true)}><Icon name="plus" size={16} /> {t.create.open}</button>
		{/if}
	{/snippet}
</PageHeader>

<div class="table-card">
	{#if !data.hasOrg}
		<EmptyState icon="users" title={t.noOrg.title} description={t.noOrg.desc}>
			<a class="btn small" href="/organizacao">{t.noOrg.link}</a>
		</EmptyState>
	{:else if rows.length === 0}
		<EmptyState icon="users" title={t.empty.title} description={t.empty.desc} />
	{:else}
		<div class="table-scroll">
			<table class="table tree">
				<thead>
					<tr>
						<th scope="col">{t.cols.group}</th>
						<th scope="col" class="num">{t.cols.level}</th>
						<th scope="col" class="num">{t.cols.members}</th>
					</tr>
				</thead>
				<tbody>
					{#each rows as { node, level } (node.id)}
						<tr data-copy={node.id}>
							<td class="primary">
								<a class="row-link" href="/grupos/{node.id}" style:padding-inline-start="{(level - 1) * 1.25}rem">
									{#if level > 1}<span class="branch" aria-hidden="true">└</span>{/if}
									<span>{node.name}<span class="sub mono">{node.slug}</span></span>
								</a>
							</td>
							<td data-label={t.cols.level} class="num">{level}/{MAX_GROUP_DEPTH}</td>
							<td data-label={t.cols.members} class="num">{f.formatInt(node.members)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</div>

{#if data.hasOrg}
	<ConfirmDialog bind:open={creating} title={t.create.title} action="?/create" confirmLabel={t.create.confirm}>
		<div class="field">
			<label for="g-name">{t.create.name}</label>
			<input id="g-name" name="name" type="text" required maxlength="120" autocomplete="off" />
		</div>
		<div class="field">
			<label for="g-slug">{t.create.slug}</label>
			<input id="g-slug" name="slug" type="text" required maxlength="63" pattern="[a-z0-9][a-z0-9\-]*" autocomplete="off"
				autocapitalize="off" spellcheck="false" aria-describedby="g-slug-hint" />
			<span class="hint" id="g-slug-hint">{t.create.slugHint}</span>
		</div>
		<div class="field">
			<label for="g-parent">{t.create.parent}</label>
			<select id="g-parent" name="parent">
				<option value="">{t.create.root}</option>
				{#each rows.filter((r) => r.level < MAX_GROUP_DEPTH) as { node, level } (node.id)}
					<option value={node.id}>{'· '.repeat(level - 1)}{node.name}</option>
				{/each}
			</select>
		</div>
		<div class="field">
			<label for="g-desc">{t.create.description} <span class="muted">{t.create.optional}</span></label>
			<textarea id="g-desc" name="description" maxlength="500" rows="2"></textarea>
		</div>
	</ConfirmDialog>
{/if}

<style>
	.branch {
		color: var(--color-text-dim);
		margin-inline-end: 0.35rem;
	}
</style>
