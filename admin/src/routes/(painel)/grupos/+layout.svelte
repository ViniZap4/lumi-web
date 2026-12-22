<script lang="ts">
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import PaneList from '#lib/components/PaneList.svelte';
	import PaneRow from '#lib/components/PaneRow.svelte';
	import Split from '#lib/components/Split.svelte';
	import { MAX_GROUP_DEPTH, flattenTree } from '#lib/enterprise.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();
	const i = i18n();
	const t = $derived(i.t.groups);
	const f = $derived(i.f);
	const rows = $derived(flattenTree(data.groups.tree));
	let creating = $state(false);
</script>

<Split root="/grupos" id="group-list" title={t.title} failed={data.groups.failed} count={rows.length ? f.formatInt(rows.length) : undefined}>
	{#snippet action()}
		{#if data.groups.hasOrg}
			<button class="btn small" type="button" data-key="a" data-opens-confirm onclick={() => (creating = true)}><Icon name="plus" size={14} />{t.create.open}</button>
		{/if}
	{/snippet}
	{#snippet list()}
		{#if !data.groups.hasOrg}
			<EmptyState title={t.noOrg.title} description={t.noOrg.desc}>
				<a class="btn small" href="/organizacao">{t.noOrg.link}</a>
			</EmptyState>
		{:else if rows.length === 0}
			<EmptyState title={t.empty.title} description={t.empty.desc} />
		{:else}
			<PaneList cols={[t.cols.group, t.cols.members]}>
				{#each rows as { node, level } (node.id)}
					<PaneRow path="/grupos/{node.id}" id={node.id} {level}>
						{node.name}{#if level > 1}<span class="sr-only"> · {t.cols.level} {level}</span>{/if}
						{#snippet value()}{f.plural(t.detail.children.members, node.members)}{/snippet}
					</PaneRow>
				{/each}
			</PaneList>
		{/if}
	{/snippet}
	{@render children()}
</Split>

{#if data.groups.hasOrg}
	<ConfirmDialog bind:open={creating} title={t.create.title} action="/grupos?/create" confirmLabel={t.create.confirm}>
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
