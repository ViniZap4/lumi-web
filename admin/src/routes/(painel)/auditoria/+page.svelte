<script lang="ts">
	import { page } from '$app/state';
	import AuditDisc from '#lib/components/AuditDisc.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import FilterMenu, { type FilterOption } from '#lib/components/FilterMenu.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Pager from '#lib/components/Pager.svelte';
	import Panel from '#lib/components/Panel.svelte';
	import Row from '#lib/components/Row.svelte';
	import Rows from '#lib/components/Rows.svelte';
	import Sentence from '#lib/components/Sentence.svelte';
	import { type AuditRow, actionFilters, actionLabel, invalidLabel, sentenceOf } from '#lib/audit.ts';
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
	/** The scopes first, then the kinds of action the search knows; one the menu does not list shows by its own name. */
	const kinds = $derived.by((): FilterOption[] => {
		const only = (acao: string) => href({ escopo: '', acao });
		const listed = [
			{ label: t.quick.all, href: only(''), on: flt.scope === 'all' && !flt.action },
			{ label: t.quick.access, href: href({ escopo: 'access', acao: '' }), on: flt.scope === 'access' },
			{ label: t.quick.panel, href: href({ escopo: 'admin', acao: '' }), on: flt.scope === 'admin' && !flt.action },
			...actionFilters(i.t).filter((x) => x.value && x.value !== 'admin.*').map((x) => ({ label: x.label, href: only(x.value), on: flt.scope !== 'access' && flt.action === x.value }))
		];
		return listed.some((x) => x.on) ? listed : [...listed, { label: actionLabel(flt.action, i.t), href: href({}), on: true }];
	});
	/** A day of the filter as the server counts it (Brasília), written out. */
	const day = (d: string) => f.formatDate(`${d}T12:00:00-03:00`);
	const range = $derived(flt.from && flt.to ? fmt(t.range, { from: day(flt.from), to: day(flt.to) }) : flt.from ? fmt(t.since, { from: day(flt.from) }) : flt.to ? fmt(t.until, { to: day(flt.to) }) : t.anyDate);
	/** Who and where, chosen in the search: each taken off by its own link. */
	const chips = $derived([
		...(flt.user ? [{ id: 'usuario', text: data.userLabel ?? flt.user }] : []),
		...(flt.vault ? [{ id: 'cofre', text: data.vaultLabel ?? flt.vault }] : [])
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
	/** The line open in place: one at a time. The address can name it, which is how it opens without JavaScript. */
	let opened = $state<number | null>(Number(page.url.searchParams.get('linha')) || null);
	function lineHref(id: number, isOpen: boolean): string {
		const q = new URLSearchParams(page.url.search);
		q.delete('linha');
		if (!isOpen) q.set('linha', String(id));
		return `/auditoria?${q}${isOpen ? '' : `#line-${id}`}`;
	}
	function toggle(e: MouseEvent, id: number, isOpen: boolean) {
		// With a modifier it is a link like any other.
		if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
		e.preventDefault();
		opened = isOpen ? null : id;
	}
	/** A page can start or end in the middle of a day: the count then says there is more, or stays out. */
	const countOf = (n: number, at: number) => (at === 0 && page.url.searchParams.has('antes') ? undefined : at === days.length - 1 && data.next ? `${n}+` : n);
	const payloadText = (p: unknown) => (p === null || p === undefined || JSON.stringify(p) === '{}' ? '' : JSON.stringify(p, null, 2));
</script>

{#snippet detail(e: AuditRow)}
	{@const about = e.subject ?? e.by}
	<dl>
		<div><dt>{t.detail.when}</dt><dd>{f.formatDateTime(e.createdAt)}</dd></div>
		{#if e.ip}<div><dt>{t.detail.ip}</dt><dd class="mono">{e.ip}</dd></div>{/if}
		{#if e.userAgent}<div><dt>{t.detail.device}</dt><dd>{e.userAgent}</dd></div>{/if}
		<div><dt>{t.detail.action}</dt><dd class="mono">{e.action}</dd></div>
		<div><dt>{t.detail.record}</dt><dd class="mono">{e.id}</dd></div>
	</dl>
	{#if payloadText(e.payload)}<pre class="cmd">{payloadText(e.payload)}</pre>{/if}
	<p class="go">
		{#if e.by}<a href="/usuarios/{e.by}">{@render who(e.by, t.open.actor)}</a>{/if}
		{#if e.subject && e.subject !== e.by}<a href="/usuarios/{e.subject}">{@render who(e.subject, t.open.person)}</a>{/if}
		{#if e.vaultId}<a href="/cofres/{e.vaultId}">{data.names.books[e.vaultId] ?? t.open.book}</a>{/if}
		{#if about && about !== flt.user}<a href={href({ usuario: about })}>{t.open.all}</a>{/if}
		<a href={href({ acao: e.action, escopo: flt.scope === 'admin' ? 'admin' : '' })}>{t.open.same}</a>
	</p>
{/snippet}
{#snippet who(id: string, unknown: string)}<bdi>{data.names.people[id] ?? unknown}</bdi>{#if data.names.handles?.[id]}{' '}<span class="mono">@{data.names.handles[id]}</span>{/if}{/snippet}

<svelte:head>
	<title>{t.title} · {i.t.common.brand.pageTitle}</title>
</svelte:head>

<PageHeader title={t.title} subtitle={t.subtitle}>
	{#snippet actions()}
		<a class="btn" href={exportHref} download data-key="x" data-safe>{t.exportCsv}</a>
	{/snippet}
</PageHeader>

<div class="toolbar">
	<form method="GET" class="search grow" role="search">
		{#each new URLSearchParams(data.query) as [name, value] (name)}<input type="hidden" {name} {value} />{/each}
		<label class="sr-only" for="busca">{t.search}</label>
		<span class="search-icon"><Icon name="search" size={16} /></span>
		<input id="busca" name="busca" type="search" placeholder={t.search} value={data.search} maxlength="64" autocomplete="off" spellcheck="false" autocapitalize="off" />
	</form>
	<FilterMenu label={t.detail.action} options={kinds} />
	<FilterMenu label={t.dates} value={range} set={dated} open={data.invalid.includes('de') || data.invalid.includes('ate')}>
		<form method="GET" class="dates">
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
			{#if dated}<a class="btn ghost" href={href({ de: '', ate: '' })}>{t.anyDate}</a>{/if}
			<p class="hint">{t.tz}</p>
		</form>
	</FilterMenu>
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

{#if data.entries.length === 0}
	<EmptyState title={data.next ? t.emptyFarTitle : active ? t.emptyFilteredTitle : t.emptyTitle}
		description={data.next ? t.emptyFarDesc : active ? t.emptyFilteredDesc : t.emptyDesc}>
		{#if active && !data.next}<a class="btn small" href="/auditoria">{t.clear}</a>{/if}
	</EmptyState>
{:else}
	{#each days as d, n (d.day)}
		<Panel id="day-{n}" title={d.day.charAt(0).toLocaleUpperCase(i.locale) + d.day.slice(1)} count={countOf(d.rows.length, n)}>
			<Rows shape="log" end="arrow">
				{#each d.rows as e (e.id)}
					{@const isOpen = opened === e.id}
					<Row opens data-copy={String(e.id)} data-kind="audit">
						{#snippet when()}<time class="clock" datetime={e.createdAt}>{f.formatLogClock(e.createdAt)}</time>{/snippet}
						{#snippet icon()}<AuditDisc row={e} names={data.names} />{/snippet}
						<a class="row-link row-open" href={lineHref(e.id, isOpen)} data-open aria-expanded={isOpen} aria-controls={isOpen ? `line-${e.id}` : undefined} onclick={(ev) => toggle(ev, e.id, isOpen)}><Sentence words={sentenceOf(e, data.names, i.t)} plain /></a>
					</Row>
					{#if isOpen}
						<tr data-part>
							<td></td>
							<td colspan="2"><div class="detail" id="line-{e.id}">{@render detail(e)}</div></td>
						</tr>
					{/if}
				{/each}
			</Rows>
		</Panel>
	{/each}
{/if}
<Pager next={data.next} param="antes" label={t.pagerLabel} />
<p class="hint">{flt.scope === 'access' ? t.accessNote : ''} {t.csvNote}</p>

<style>
	.dates {
		width: 232px;
		padding: 10px;
	}
	.dates .btn {
		width: 100%;
		margin-bottom: 6px;
	}
	.dates .hint {
		margin: 2px 0 0;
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
	.detail {
		scroll-margin-top: 130px;
		margin-left: 35px;
	}
	dl {
		margin: 0;
	}
	dl > div {
		display: grid;
		grid-template-columns: 120px minmax(0, 1fr);
		min-height: 28px;
		align-items: center;
	}
	dt {
		color: var(--ink-3);
	}
	dd {
		margin: 0;
		overflow-wrap: anywhere;
	}
	.go {
		display: flex;
		flex-wrap: wrap;
		gap: 6px 18px;
		margin: 8px 0 0;
	}
	pre.cmd {
		margin: 8px 0;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
		font-size: 11.5px;
	}
</style>
