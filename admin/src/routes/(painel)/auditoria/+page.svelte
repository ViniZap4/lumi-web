<script lang="ts">
	import AuditDisc from '#lib/components/AuditDisc.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Pager from '#lib/components/Pager.svelte';
	import Sentence from '#lib/components/Sentence.svelte';
	import { type AuditRow, actionLabel, invalidLabel, sentenceOf } from '#lib/audit.ts';
	import { fmt } from '#lib/i18n/format.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const i = i18n();
	const t = $derived(i.t.audit);
	const f = $derived(i.f);

	const flt = $derived(data.filters);
	const dated = $derived(!!flt.from || !!flt.to);
	const active = $derived(flt.scope !== 'all' || !!flt.user || !!flt.vault || !!flt.action || dated);
	const exportHref = $derived(data.query ? `/auditoria/exportar?${data.query}` : '/auditoria/exportar');

	/** The same filters with some changed: '' takes one off. */
	function href(change: Record<string, string>): string {
		const q = new URLSearchParams(data.query);
		for (const [k, v] of Object.entries(change)) if (v) q.set(k, v);
			else q.delete(k);
		const s = q.toString();
		return s ? `/auditoria?${s}` : '/auditoria';
	}
	const quick = $derived([
		{ id: 'all', href: href({ escopo: '', acao: '' }), on: flt.scope === 'all' && !flt.action },
		{ id: 'access', href: href({ escopo: 'access', acao: '' }), on: flt.scope === 'access' },
		{ id: 'signIns', href: href({ escopo: '', acao: 'auth.*' }), on: flt.scope === 'all' && flt.action === 'auth.*' },
		{ id: 'panel', href: href({ escopo: 'admin', acao: '' }), on: flt.scope === 'admin' && !flt.action }
	] as const);
	/** What is being filtered besides the quick filters, each taken off by its own link. */
	const chips = $derived([
		...(flt.user ? [{ id: 'usuario', text: data.userLabel ?? flt.user }] : []),
		...(flt.vault ? [{ id: 'cofre', text: data.vaultLabel ?? flt.vault }] : []),
		...(flt.action && !quick.some((x) => x.on) ? [{ id: 'acao', text: actionLabel(flt.action, i.t) }] : [])
	]);

	const days = $derived.by(() => {
		const out: { day: string; rows: AuditRow[] }[] = [];
		for (const e of data.entries) {
			const day = f.formatLogDay(e.createdAt);
			const last = out[out.length - 1];
			if (last?.day === day) last.rows.push(e);
			else out.push({ day, rows: [e] });
		}
		return out;
	});
	const payloadText = (p: unknown) => (p === null || p === undefined || JSON.stringify(p) === '{}' ? '' : JSON.stringify(p, null, 2));
</script>

{#snippet who(id: string, unknown: string)}<bdi>{data.names.people[id] ?? unknown}</bdi>{#if data.names.handles?.[id]}{' '}<span class="mono">@{data.names.handles[id]}</span>{/if}{/snippet}

<svelte:head>
	<title>{t.title} · {i.t.common.brand.pageTitle}</title>
</svelte:head>

<PageHeader title={t.title} subtitle={t.subtitle}>
	{#snippet actions()}
		<a class="btn" href={exportHref} download data-key="x" data-safe>{t.exportCsv} <kbd aria-hidden="true">x</kbd></a>
	{/snippet}
</PageHeader>

<div class="toolbar">
	<form method="GET" class="search grow" role="search">
		{#each new URLSearchParams(data.query) as [name, value] (name)}<input type="hidden" {name} {value} />{/each}
		<label class="sr-only" for="busca">{t.search}</label>
		<span class="search-icon"><Icon name="search" size={16} /></span>
		<input id="busca" name="busca" type="search" placeholder={t.search} value={data.search} maxlength="64" autocomplete="off" spellcheck="false" autocapitalize="off" />
	</form>
	<nav class="segmented" aria-label={t.filtersLabel}>
		{#each quick as x (x.id)}<a href={x.href} aria-current={x.on ? 'true' : undefined}>{t.quick[x.id]}</a>{/each}
	</nav>
	<details class="dates" open={dated || data.invalid.includes('de') || data.invalid.includes('ate')}>
		<summary>{t.quick.dates}</summary>
		<form method="GET">
			{#each new URLSearchParams(data.query) as [name, value] (name)}{#if name !== 'de' && name !== 'ate'}<input type="hidden" {name} {value} />{/if}{/each}
			<div class="field">
				<label for="f-from">{t.from}</label>
				<input id="f-from" name="de" type="date" value={flt.from} aria-invalid={data.invalid.includes('de') ? 'true' : undefined} />
			</div>
			<div class="field">
				<label for="f-to">{t.to}</label>
				<input id="f-to" name="ate" type="date" value={flt.to} aria-invalid={data.invalid.includes('ate') ? 'true' : undefined} />
			</div>
			<button class="btn" type="submit">{t.filter}</button>
			<p class="hint">{t.tz}</p>
		</form>
	</details>
</div>

{#if data.invalid.length > 0}
	<div class="banner warn" role="alert"><Icon name="alert" /><p>{fmt(t.ignored, { fields: data.invalid.map((k) => invalidLabel(k, i.t)).join(', ') })}</p></div>
{/if}
{#if data.unknown.length > 0}
	<div class="banner warn" role="alert"><Icon name="alert" /><p>{fmt(t.noMatch, { fields: data.unknown.map((k) => invalidLabel(k, i.t)).join(t.or) })}</p></div>
{/if}
{#if data.search}
	<section class="which" aria-labelledby="which">
		<h2 id="which">{data.suggestions.length ? fmt(t.which, { q: data.search }) : fmt(t.nobody, { q: data.search })}</h2>
		{#if data.suggestions.length}
			<ul>
				{#each data.suggestions as s (s.param + s.value)}
					<li><a href={href({ [s.param]: s.value, ...(s.param === 'acao' ? { escopo: '' } : {}) })}>{s.label} <small>{t.kinds[s.kind]}{#if s.kind !== 'action'}{' '}<span class="mono">{s.id}</span>{/if}</small></a></li>
				{/each}
			</ul>
		{/if}
	</section>
{/if}
{#if chips.length > 0}
	<p class="chips">
		{t.only}
		{#each chips as c (c.id)}<a href={href({ [c.id]: '' })} aria-label={fmt(t.takeOff, { name: c.text })}>{c.text} <Icon name="x" size={12} /></a>{/each}
	</p>
{/if}

<div class="table-card">
	{#if data.entries.length === 0}
		<EmptyState title={data.next ? t.emptyFarTitle : active ? t.emptyFilteredTitle : t.emptyTitle}
			description={data.next ? t.emptyFarDesc : active ? t.emptyFilteredDesc : t.emptyDesc}>
			{#if active && !data.next}<a class="btn small" href="/auditoria">{t.clear}</a>{/if}
		</EmptyState>
	{:else}
		{#each days as d, n (d.day)}
			<section class="day" aria-labelledby="day-{n}">
				<h2 id="day-{n}">{d.day}</h2>
				<table class="table lines">
					<tbody>
						{#each d.rows as e (e.id)}
							{@const words = sentenceOf(e, data.names, i.t)}
							<tr data-copy={String(e.id)} data-kind="audit">
								<td>
									<details>
										<summary>
											<AuditDisc row={e} names={data.names} />
											<span class="what"><Sentence {words} plain /></span>
											<time datetime={e.createdAt}>{f.formatLogClock(e.createdAt)}</time>
										</summary>
										<dl>
											<div><dt>{t.detail.when}</dt><dd>{f.formatDateTime(e.createdAt)}</dd></div>
											{#if e.ip}<div><dt>{t.detail.ip}</dt><dd class="mono">{e.ip}</dd></div>{/if}
											{#if e.userAgent}<div><dt>{t.detail.device}</dt><dd>{e.userAgent}</dd></div>{/if}
											<div><dt>{t.detail.action}</dt><dd class="mono">{e.action}</dd></div>
											<div><dt>{t.detail.record}</dt><dd class="mono">{e.id}</dd></div>
										</dl>
										<p class="go">
											{#if e.by}<a href="/usuarios/{e.by}">{@render who(e.by, t.open.actor)}</a>{/if}
											{#if e.subject && e.subject !== e.by}<a href="/usuarios/{e.subject}">{@render who(e.subject, t.open.person)}</a>{/if}
											{#if e.vaultId}<a href="/cofres/{e.vaultId}">{data.names.books[e.vaultId] ?? t.open.book}</a>{/if}
											<a href={href({ acao: e.action, escopo: flt.scope === 'access' ? '' : flt.scope === 'admin' ? 'admin' : '' })}>{t.open.same}</a>
										</p>
										{#if payloadText(e.payload)}<pre class="cmd">{payloadText(e.payload)}</pre>{/if}
									</details>
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</section>
		{/each}
	{/if}
</div>
<Pager next={data.next} param="antes" label={t.pagerLabel} />
<p class="hint">{flt.scope === 'access' ? t.accessNote : ''} {t.csvNote}</p>

<style>
	.dates {
		position: relative;
		font-size: 12.5px;
	}
	.dates > summary {
		list-style: none;
		margin-left: -8px;
		padding: 4px 9px;
		border-radius: 7px;
		color: var(--ink-3);
		cursor: pointer;
	}
	.dates > summary::-webkit-details-marker {
		display: none;
	}
	.dates > summary:hover,
	.dates[open] > summary {
		color: var(--ink-1);
	}
	.dates > form {
		position: absolute;
		z-index: 5;
		right: 0;
		top: calc(100% + 6px);
		width: 232px;
		padding: 14px;
		border-radius: var(--radius-lg);
		background: var(--plane-read);
		box-shadow: var(--elev-3);
	}
	.dates .btn {
		width: 100%;
	}
	.dates .hint {
		margin: 8px 0 0;
	}
	@media (min-width: 900px) {
		.dates > form {
			right: auto;
			left: 0;
		}
	}
	.which {
		margin: 0 0 18px;
	}
	.which h2 {
		margin: 0 0 8px;
		font-weight: 500;
		color: var(--ink-2);
	}
	.which ul {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.which a,
	.chips a {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 28px;
		padding: 0 10px;
		border-radius: 7px;
		background: var(--surface-2);
		color: var(--ink-1);
		text-decoration: none;
	}
	.which a:hover,
	.chips a:hover {
		background: var(--accent-soft);
	}
	.which small {
		font-size: 12px;
		color: var(--ink-2);
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
		margin: 0 0 18px;
		color: var(--ink-3);
	}
	.day {
		margin: 0 0 22px;
	}
	.day h2 {
		margin: 0 0 4px;
		padding-left: var(--inset);
		font-size: 12px;
		font-weight: 560;
		color: var(--ink-3);
	}
	.day h2::first-letter {
		text-transform: uppercase;
	}
	.table td {
		padding: 0;
	}
	td summary {
		display: flex;
		align-items: center;
		gap: 11px;
		min-height: 38px;
		padding: 5px var(--inset);
		border-radius: var(--radius);
		list-style: none;
		cursor: pointer;
	}
	td summary::-webkit-details-marker {
		display: none;
	}
	.table td > details {
		display: block;
	}
	.what {
		flex: 1;
		min-width: 0;
	}
	time {
		flex: none;
		color: var(--ink-3);
		font-variant-numeric: tabular-nums;
	}
	details[open] > dl {
		display: flex;
		flex-wrap: wrap;
		gap: 10px 28px;
		margin: 4px var(--inset) 10px 47px;
	}
	dl > div {
		min-width: 0;
	}
	dt {
		font-size: 11.5px;
		color: var(--ink-3);
	}
	dd {
		margin: 0;
		overflow-wrap: anywhere;
	}
	.go {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 16px;
		margin: 0 var(--inset) 12px 47px;
	}
	@media (max-width: 719px) {
		td summary {
			padding: 3px 0;
			min-height: 30px;
		}
		details[open] > dl,
		.go,
		td pre.cmd {
			margin-inline: 35px 0;
		}
	}
	pre.cmd {
		margin: 0 var(--inset) 12px 47px;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
		font-size: 11.5px;
	}
</style>
