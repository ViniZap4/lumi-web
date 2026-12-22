<script lang="ts">
	import EmptyState from '#lib/components/EmptyState.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Pager from '#lib/components/Pager.svelte';
	import { actionFilters, actionLabel, actionTone, actorOf, invalidLabel, partiesOf, targetOf } from '#lib/audit.ts';
	import { shortId } from '#lib/format.ts';
	import { fmt } from '#lib/i18n/format.ts';
	import { parts } from '#lib/i18n/slots.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const i = i18n();
	const t = $derived(i.t.audit);
	const f = $derived(i.f);
	const filters = $derived(actionFilters(i.t));

	const knownAction = $derived(filters.some((a) => a.value === data.filters.action));
	const active = $derived(
		data.filters.scope === 'admin' || !!data.filters.user || !!data.filters.vault || !!data.filters.action || !!data.filters.from || !!data.filters.to
	);
	const exportHref = $derived(data.query ? `/auditoria/exportar?${data.query}` : '/auditoria/exportar');

	function payloadText(p: unknown): string {
		return p === null || p === undefined ? '' : JSON.stringify(p, null, 2);
	}

	function filterHref(name: string, value: string): string {
		const q = new URLSearchParams(data.query);
		q.set(name, value);
		return `/auditoria?${q}`;
	}
</script>

<svelte:head>
	<title>{t.title} · {i.t.common.brand.pageTitle}</title>
</svelte:head>

<PageHeader title={t.title} subtitle={t.subtitle}>
	{#snippet actions()}
		<a class="btn" href={exportHref} download data-key="x" data-safe>{t.exportCsv} <kbd aria-hidden="true">x</kbd></a>
	{/snippet}
</PageHeader>

<form method="GET" class="filters" aria-label={t.filtersLabel}>
	<div class="field">
		<label for="f-action">{t.action}</label>
		<select id="f-action" name="acao" value={data.filters.action}>
			{#each filters as a (a.value)}
				<option value={a.value}>{a.label}</option>
			{/each}
			{#if data.filters.action && !knownAction}
				<option value={data.filters.action}>{actionLabel(data.filters.action, i.t)}</option>
			{/if}
		</select>
	</div>
	<div class="field">
		<label for="f-user">{t.user}</label>
		<input id="f-user" name="usuario" type="text" value={data.filters.user} placeholder={t.userPlaceholder} autocomplete="off"
			spellcheck="false" autocapitalize="off" aria-invalid={data.invalid.includes('usuario') || data.unknown.includes('usuario') ? 'true' : undefined} />
	</div>
	<div class="field">
		<label for="f-vault">{t.vault}</label>
		<input id="f-vault" name="cofre" type="text" value={data.filters.vault} placeholder={t.vaultPlaceholder} autocomplete="off"
			spellcheck="false" autocapitalize="off" aria-invalid={data.invalid.includes('cofre') || data.unknown.includes('cofre') ? 'true' : undefined} />
	</div>
	<div class="field">
		<label for="f-from">{t.from}</label>
		<input id="f-from" name="de" type="date" value={data.filters.from} aria-invalid={data.invalid.includes('de') ? 'true' : undefined} />
	</div>
	<div class="field">
		<label for="f-to">{t.to}</label>
		<input id="f-to" name="ate" type="date" value={data.filters.to} aria-invalid={data.invalid.includes('ate') ? 'true' : undefined} />
	</div>
	<div class="field">
		<label for="f-scope">{t.origin}</label>
		<select id="f-scope" name="escopo" value={data.filters.scope}>
			<option value="all">{t.originAll}</option>
			<option value="admin">{t.originAdmin}</option>
		</select>
	</div>
	<div class="row buttons">
		<button class="btn primary" type="submit"><Icon name="filter" size={15} /> {t.filter}</button>
		{#if active}<a class="btn ghost" href="/auditoria">{t.clear}</a>{/if}
	</div>
	<p class="hint full">{t.tz}</p>
</form>

{#if data.invalid.length > 0}
	<div class="banner warn" role="alert"><Icon name="alert" /><p>{fmt(t.ignored, { fields: data.invalid.map((k) => invalidLabel(k, i.t)).join(', ') })}</p></div>
{/if}
{#if data.unknown.length > 0}
	<div class="banner warn" role="alert"><Icon name="alert" /><p>{fmt(t.noMatch, { fields: data.unknown.map((k) => invalidLabel(k, i.t)).join(t.or) })}</p></div>
{/if}
{#if data.userLabel || data.vaultLabel}
	<p class="muted">
		{#each parts(data.userLabel && data.vaultLabel ? t.filtering.both : data.userLabel ? t.filtering.user : t.filtering.vault) as part, k (k)}{#if 'text' in part}{part.text}{:else if part.slot === 'user'}<a href="/usuarios/{data.userId}">{data.userLabel}</a>{:else}<a class="mono" href="/cofres/{data.vaultId}">{data.vaultLabel}</a>{/if}{/each}
	</p>
{/if}

<div class="table-card">
	{#if data.entries.length === 0}
		<EmptyState title={active ? t.emptyFilteredTitle : t.emptyTitle}
			description={active ? t.emptyFilteredDesc : t.emptyDesc} />
	{:else}
		<div class="table-scroll">
			<table class="table">
				<thead>
					<tr>
						<th scope="col">{t.cols.when}</th>
						<th scope="col">{t.cols.action}</th>
						<th scope="col">{t.cols.who}</th>
						<th scope="col">{t.cols.ip}</th>
						<th scope="col">{t.cols.details}</th>
					</tr>
				</thead>
				<tbody>
					{#each data.entries as e (e.id)}
						{@const actor = actorOf(e, i.t)}
						{@const target = targetOf(e)}
						{@const who = partiesOf(e)}
						<tr>
							<td data-label={t.cols.when} class="nowrap" title={f.formatDateTime(e.createdAt)}>
								{f.formatDateTime(e.createdAt)}<span class="sub">{f.formatRelative(e.createdAt)}</span>
							</td>
							<td data-label={t.cols.action}>
								<a class="action {actionTone(e.action)}" href={filterHref('acao', e.action)} title={fmt(t.filterBy, { action: e.action })}>
									<span class="dot" aria-hidden="true"></span>{actionLabel(e.action, i.t)}
								</a>
							</td>
							<td data-label={t.cols.who} class="wide">
								{#if actor}<span class="actor">{actor}</span>{/if}
								{#if target}<span class="mono target">{target}</span>{/if}
								{#if who.subject}<a href="/usuarios/{who.subject}" title={who.subject}>{fmt(i.t.components.feed.user, { id: shortId(who.subject) })}</a>{/if}
								{#if e.vaultId}<a href="/cofres/{e.vaultId}" title={e.vaultId}>{fmt(i.t.components.feed.vault, { id: shortId(e.vaultId) })}</a>{/if}
								{#if who.actor}<span class="by">{i.t.components.feed.by} <a href="/usuarios/{who.actor}" title={who.actor}>{fmt(i.t.components.feed.user, { id: shortId(who.actor) })}</a></span>{/if}
								{#if !actor && !target && !e.userId && !e.vaultId}<span class="muted">—</span>{/if}
							</td>
							<td data-label={t.cols.ip} class="mono">{e.ip ?? '—'}</td>
							<td data-label={t.cols.details}>
								{#if payloadText(e.payload) || e.userAgent}
									<details>
										<summary>#{e.id}</summary>
										{#if payloadText(e.payload)}<pre class="payload">{payloadText(e.payload)}</pre>{/if}
										{#if e.userAgent}<p class="hint">{e.userAgent}</p>{/if}
									</details>
								{:else}
									<span class="muted">#{e.id}</span>
								{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</div>
<Pager next={data.next} param="antes" label={t.pagerLabel} />
<p class="hint">{t.csvNote}</p>

<style>
	.filters {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(10.5rem, 1fr));
		gap: 0 0.9rem;
		align-items: end;
	}
	.buttons {
		margin-bottom: 0.9rem;
	}
	.full {
		grid-column: 1 / -1;
		margin: 0;
	}
	.sub {
		display: block;
		font-size: 0.78rem;
		color: var(--color-text-dim);
	}
	.action {
		--tone: var(--color-muted);
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
		color: var(--color-text);
		text-decoration: none;
		font-weight: 550;
	}
	.action:hover {
		color: var(--color-primary);
	}
	.action.admin {
		--tone: var(--color-secondary);
	}
	.action.alert {
		--tone: var(--color-error);
	}
	.action.auth {
		--tone: var(--color-accent);
	}
	.dot {
		flex: none;
		width: 7px;
		height: 7px;
		border-radius: 50%;
		background: var(--tone);
	}
	.wide > * + * {
		margin-left: 0.5rem;
	}
	.actor {
		color: var(--color-secondary);
		font-weight: 600;
	}
	.target {
		color: var(--color-text-2);
	}
	summary {
		cursor: pointer;
		color: var(--color-text-dim);
	}
	.payload {
		margin: 0.4rem 0;
		max-width: 32rem;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
		font-size: 0.78rem;
	}
</style>
