<script lang="ts">
	import EmptyState from '#lib/components/EmptyState.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import { shortId } from '#lib/format.ts';
	import { fmt } from '#lib/i18n/format.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const i = i18n();
	const t = $derived(i.t.access);
	const f = $derived(i.f);

	const users = $derived(new Map(data.labels.users.map((u) => [u.id, u])));
	const vaults = $derived(new Map(data.labels.vaults.map((v) => [v.id, v])));
	const groups = $derived(new Map(data.labels.groups.map((g) => [g.id, g])));

	const current = $derived.by(() => {
		const fl = data.filter;
		if (!fl) return null;
		if ('user' in fl) return { key: 'usuario', id: fl.user, label: users.get(fl.user)?.username ?? shortId(fl.user) };
		if ('group' in fl) return { key: 'grupo', id: fl.group, label: groups.get(fl.group)?.name ?? shortId(fl.group) };
		return { key: 'cofre', id: fl.vault, label: vaults.get(fl.vault)?.slug ?? shortId(fl.vault) };
	});

	/** One reason of the chain (§6.6) in words: owner, direct, group:<slug>, group-owner:<slug>, org. */
	function via(v: string): string {
		const [kind, slug] = v.split(/:(.*)/s);
		if (kind === 'group' && slug) return fmt(t.via.group, { slug });
		if (kind === 'group-owner' && slug) return fmt(t.via.groupOwner, { slug });
		if (kind === 'owner') return t.via.owner;
		if (kind === 'direct') return t.via.direct;
		if (kind === 'org') return t.via.org;
		return v;
	}
	function ceiling(c: string): string {
		return (t.ceilings as Record<string, string>)[c] ?? c;
	}
	const submit = (e: Event) => (e.currentTarget as HTMLSelectElement).form?.requestSubmit();
</script>

<svelte:head>
	<title>{t.title} · {i.t.common.brand.pageTitle}</title>
</svelte:head>

<PageHeader eyebrow={t.eyebrow} title={t.title} subtitle={t.subtitle}>
	{#snippet actions()}
		{#if current}
			<a class="btn" href="/acesso/exportar?{current.key}={current.id}" download><Icon name="download" size={16} /> {t.export.button}</a>
		{/if}
	{/snippet}
</PageHeader>

{#if !data.hasOrg}
	<div class="table-card">
		<EmptyState icon="lock" title={i.t.groups.noOrg.title} description={t.noOrg}>
			<a class="btn small" href="/organizacao">{i.t.groups.noOrg.link}</a>
		</EmptyState>
	</div>
{:else}
	<div class="pickers">
		<form method="GET" class="pick">
			<label for="ac-user">{t.pick.user}</label>
			<select id="ac-user" name="usuario" onchange={submit}>
				<option value="">{t.pick.choose}</option>
				{#each data.labels.users as u (u.id)}<option value={u.id} selected={current?.id === u.id}>{u.username}</option>{/each}
			</select>
			<button class="btn small" type="submit">{t.pick.show}</button>
		</form>
		<form method="GET" class="pick">
			<label for="ac-group">{t.pick.group}</label>
			<select id="ac-group" name="grupo" onchange={submit}>
				<option value="">{t.pick.choose}</option>
				{#each data.labels.groups as g (g.id)}<option value={g.id} selected={current?.id === g.id}>{g.name} ({g.slug})</option>{/each}
			</select>
			<button class="btn small" type="submit">{t.pick.show}</button>
		</form>
		<form method="GET" class="pick">
			<label for="ac-vault">{t.pick.vault}</label>
			<select id="ac-vault" name="cofre" onchange={submit}>
				<option value="">{t.pick.choose}</option>
				{#each data.labels.vaults as v (v.id)}<option value={v.id} selected={current?.id === v.id}>{v.slug}</option>{/each}
			</select>
			<button class="btn small" type="submit">{t.pick.show}</button>
		</form>
	</div>

	<p class="hint">{t.note}</p>

	<div class="table-card">
		{#if !current}
			<EmptyState icon="lock" title={t.empty.pickTitle} description={t.empty.pickDesc} />
		{:else if data.rows.length === 0}
			<EmptyState icon="lock" title={fmt(t.empty.noneTitle, { name: current.label })} description={t.empty.noneDesc} />
		{:else}
			<div class="table-scroll">
				<table class="table">
					<caption class="sr-only">{fmt(t.caption, { name: current.label, n: data.rows.length })}</caption>
					<thead>
						<tr>
							<th scope="col">{t.cols.user}</th>
							<th scope="col">{t.cols.vault}</th>
							<th scope="col">{t.cols.level}</th>
							<th scope="col">{t.cols.via}</th>
							<th scope="col">{t.cols.ceilings}</th>
						</tr>
					</thead>
					<tbody>
						{#each data.rows as r (r.user + r.vault)}
							{@const u = users.get(r.user)}
							{@const v = vaults.get(r.vault)}
							<tr data-copy={r.vault}>
								<td class="primary"><a class="row-link" href="/acesso?usuario={r.user}">{u?.username ?? shortId(r.user)}</a></td>
								<td data-label={t.cols.vault}>
									<a href="/cofres/{r.vault}" class="mono">{v?.slug ?? shortId(r.vault)}</a>
									{#if v?.kind && v.kind !== 'standard'}<span class="muted"> · {i.t.vaults.kinds[v.kind as 'personal' | 'group' | 'org']}</span>{/if}
								</td>
								<td data-label={t.cols.level}><span class="level {r.level}">{t.levels[r.level]}</span></td>
								<td data-label={t.cols.via}>{r.via.map(via).join(' · ') || '—'}</td>
								<td data-label={t.cols.ceilings} class="muted">{r.ceilings.map(ceiling).join(' · ') || '—'}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
			<p class="hint">{f.plural(t.count, data.rows.length)}</p>
		{/if}
	</div>
{/if}

<style>
	.pickers {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(15rem, 1fr));
		gap: 0.75rem;
		margin-bottom: 0.75rem;
	}
	.pick {
		display: grid;
		grid-template-columns: 1fr auto;
		gap: 0.35rem 0.5rem;
		align-items: end;
	}
	.pick label {
		grid-column: 1 / -1;
		font-size: 0.8rem;
		font-weight: 600;
		color: var(--color-text-dim);
	}
	.pick select {
		min-width: 0;
	}
	.level {
		font-weight: 650;
	}
	.level.admin {
		color: var(--color-primary);
	}
	.level.read,
	.level.comment {
		color: var(--color-text-dim);
	}
</style>
