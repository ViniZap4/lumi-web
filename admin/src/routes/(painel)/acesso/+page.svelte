<script lang="ts">
	import EmptyState from '#lib/components/EmptyState.svelte';
	import Named from '#lib/components/Named.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Panel from '#lib/components/Panel.svelte';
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
	/** What the filter already says is not said again on every row. */
	const byUser = $derived(current?.key === 'usuario');
	const byVault = $derived(current?.key === 'cofre');
	const submit = (e: Event) => (e.currentTarget as HTMLSelectElement).form?.requestSubmit();
</script>

<svelte:head>
	<title>{t.title} · {i.t.common.brand.pageTitle}</title>
</svelte:head>

<PageHeader title={t.title} subtitle={t.subtitle}>
	{#snippet actions()}
		{#if current}
			<a class="btn" href="/acesso/exportar?{current.key}={current.id}" download>{t.export.button}</a>
		{/if}
	{/snippet}
</PageHeader>

{#if !data.hasOrg}
	<EmptyState title={i.t.groups.noOrg.title} description={t.noOrg}>
		<a class="btn small" href="/organizacao">{i.t.groups.noOrg.link}</a>
	</EmptyState>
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

	{#if !current}
		<EmptyState title={t.empty.pickTitle} description={t.empty.pickDesc} />
	{:else}
		<div data-wide>
			<Panel id="access-matrix" title={current.label} count={data.rows.length ? f.plural(t.count, data.rows.length) : undefined}>
				{#if data.rows.length === 0}
					<p>{fmt(t.empty.noneTitle, { name: current.label })}. {t.empty.noneDesc}</p>
				{:else}
					<table class="rows matrix">
						<caption class="sr-only">{fmt(t.caption, { name: current.label, count: f.plural(t.count, data.rows.length) })}</caption>
						<thead>
							<tr>
								{#if !byUser}<th scope="col">{t.cols.user}</th>{/if}
								{#if !byVault}<th scope="col">{t.cols.vault}</th>{/if}
								<th scope="col">{t.cols.level}</th>
								<th scope="col">{t.cols.via}</th>
								<th scope="col">{t.cols.ceilings}</th>
							</tr>
						</thead>
						<tbody>
							{#each data.rows as r (r.user + r.vault)}
								{@const u = users.get(r.user)}
								{@const v = vaults.get(r.vault)}
								{@const why = r.via.map(via).join(' · ')}
								{@const cut = r.ceilings.map(ceiling).join(' · ')}
								<tr data-copy={r.vault} data-about={[why, cut && fmt(i.t.members.ceilings, { list: cut })].filter(Boolean).join(' · ') || undefined}>
									{#if !byUser}<td class="primary who"><span class="one"><a class="row-link" href="/acesso?usuario={r.user}">{#if u}<Named name={u.name} id={u.username} person />{:else}{shortId(r.user)}{/if}</a></span></td>{/if}
									{#if !byVault}<td class="book" class:primary={byUser}><span class="one">
										<a class:row-link={byUser} href="/cofres/{r.vault}">{v?.name || v?.slug || shortId(r.vault)}</a>
										{#if v?.kind && v.kind !== 'standard'}<span class="muted"> · {i.t.vaults.kinds[v.kind as 'personal' | 'group' | 'org']}</span>{/if}
									</span></td>{/if}
									<td class="at"><span class="level {r.level}">{t.levels[r.level]}</span></td>
									<td class="via"><span class="one" title={why || undefined}>{why || '—'}</span></td>
									<td class="cut">{#if cut}<span class="one" title={cut}>{cut}</span>{/if}</td>
								</tr>
							{/each}
						</tbody>
					</table>
				{/if}
			</Panel>
		</div>
	{/if}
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
		color: var(--ink-3);
	}
	.pick select {
		min-width: 0;
	}
	/* Columns of their own: who, the book, and why they reach it. */
	@media (min-width: 720px) {
		.matrix {
			table-layout: fixed;
		}
		.matrix th:last-child {
			width: 20%;
		}
	}
	.matrix :is(.via, .cut) {
		color: var(--ink-3);
	}
	.matrix .who {
		font-weight: 550;
	}
	.matrix th {
		height: auto;
		padding: 0 6px 4px;
		text-align: left;
		font-size: 11.5px;
		font-weight: 450;
		line-height: inherit;
		color: var(--ink-3);
	}
	.matrix th:first-child {
		padding-left: var(--inset);
	}
	@media (min-width: 720px) {
		.matrix th:first-child {
			width: 28%;
		}
		.matrix th:nth-last-child(3) {
			width: 104px;
		}
	}
	/* No hover, or no margin line: the sources show whole. */
	@media (max-width: 719px), (hover: none) {
		.matrix :is(.via, .cut) .one {
			white-space: normal;
		}
	}
	@media (max-width: 719px) {
		.matrix tbody tr:not([hidden]) {
			grid-template: 'who at' auto 'book book' auto 'via via' auto 'cut cut' auto / minmax(0, 1fr) auto;
		}
		.matrix .book.primary {
			grid-area: who;
		}
		.who {
			grid-area: who;
		}
		.at {
			grid-area: at;
		}
		.book {
			grid-area: book;
		}
		.via {
			grid-area: via;
			font-size: 12px;
		}
		.cut {
			grid-area: cut;
			font-size: 12px;
		}
	}
	.level {
		font-weight: 650;
	}
	.level.admin {
		color: var(--color-primary);
	}
	.level.read,
	.level.comment {
		color: var(--ink-3);
	}
</style>
