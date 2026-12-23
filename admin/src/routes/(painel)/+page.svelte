<script lang="ts">
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import { invalidate } from '$app/navigation';
	import { page } from '$app/state';
	import { fmt } from '#lib/i18n/format.ts';
	import AuditDisc from '#lib/components/AuditDisc.svelte';
	import Disc from '#lib/components/Disc.svelte';
	import Icon, { type IconName } from '#lib/components/Icon.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Panel from '#lib/components/Panel.svelte';
	import Row from '#lib/components/Row.svelte';
	import Rows from '#lib/components/Rows.svelte';
	import Sentence from '#lib/components/Sentence.svelte';
	import { aboutOf, sentenceOf } from '#lib/audit.ts';
	import { withToast } from '#lib/enhance.ts';
	import { daysUntil } from '#lib/format.ts';
	import { parts } from '#lib/i18n/slots.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const i = i18n();
	const t = $derived(i.t.overview);
	const f = $derived(i.f);

	const s = $derived(data.status);
	const days = $derived(daysUntil(s.token.expiresAt, data.fetchedAt));
	const uptime = $derived(f.formatDuration(data.fetchedAt - Date.parse(s.startedAt)));
	const active = $derived(s.users - s.usersDisabled);
	/** Nobody but the first admin and no books: the page says what to do first instead of an empty list. */
	const fresh = $derived(s.users <= 1 && s.vaults === 0);
	const facts = $derived([fmt(t.up, { uptime }), fmt(t.db, { ms: f.formatMs(s.dbLatencyMs) })]);
	const figures = $derived([
		{ id: 'people', n: active, forms: t.figures.people },
		{ id: 'books', n: s.vaults, forms: t.figures.books },
		{ id: 'notes', n: s.notes, forms: t.figures.notes },
		{ id: 'sessions', n: s.sessions, forms: t.figures.sessions }
	]);

	type Alert = { id: string; tone: 'err' | 'warn'; icon?: IconName; text: string; name?: string; href?: string; cta?: string; unlock?: string };
	const alerts = $derived.by(() => {
		const out: Alert[] = [];
		if (s.schemaDirty) {
			out.push({ id: 'schema', tone: 'err', text: fmt(t.alerts.dirty, { version: s.schemaVersion }) });
		} else if (s.pendingMigrations > 0) {
			out.push({ id: 'schema', tone: 'warn', text: f.plural(t.alerts.pending, s.pendingMigrations, { version: s.schemaVersion }) });
		} else if (s.pendingMigrations < 0) {
			out.push({ id: 'schema', tone: 'warn', text: t.alerts.pendingUnknown });
		}
		// A password session lasts at most 12 h by design: only terminal tokens get the "renew it" alert.
		if (s.token.kind === 'token' && days < 7) {
			out.push({ id: 'token', tone: days < 1 ? 'err' : 'warn', text: fmt(t.alerts.tokenExpires, { name: s.token.name, when: f.formatRelative(s.token.expiresAt) }), href: '/tokens', cta: i.t.nav.items.tokens });
		}
		const waiting: number = page.data.requests ?? 0;
		if (waiting > 0) out.push({ id: 'requests', tone: 'warn', icon: 'entry', text: f.plural(i.t.requests.waiting, waiting), href: '/pedidos', cta: i.t.requests.see });
		for (const u of data.locked) {
			out.push({ id: u.id, tone: 'warn', icon: 'lock', text: f.plural(t.alerts.lockedOne, u.failedLogins, { name: '{name}' }), name: u.name, href: `/usuarios/${u.id}`, unlock: u.id });
		}
		const more = s.usersLocked - data.locked.length;
		if (more > 0) {
			out.push({ id: 'locked', tone: 'warn', icon: 'lock', text: f.plural(data.locked.length ? t.alerts.lockedMore : t.alerts.locked, more), href: '/usuarios?estado=locked', cta: t.alerts.viewAccounts });
		}
		if (s.loginFailures24h >= 20) {
			out.push({ id: 'failures', tone: 'err', text: fmt(t.alerts.failures, { n: f.formatInt(s.loginFailures24h) }), href: '/auditoria?acao=auth.login_failed', cta: t.alerts.viewFailures });
		}
		if (s.dbLatencyMs >= 250) {
			out.push({ id: 'db', tone: 'warn', text: fmt(t.alerts.slowDb, { ms: f.formatMs(s.dbLatencyMs) }) });
		}
		return out;
	});

	let refreshing = false;
	let failed = $state(false);

	async function refresh() {
		if (refreshing) return;
		refreshing = true;
		try {
			await invalidate('admin:overview');
			failed = false;
		} catch {
			failed = true;
		} finally {
			refreshing = false;
		}
	}

	onMount(() => {
		const tick = () => document.visibilityState === 'visible' && refresh();
		const timer = setInterval(tick, 15_000);
		document.addEventListener('visibilitychange', tick);
		return () => {
			clearInterval(timer);
			document.removeEventListener('visibilitychange', tick);
		};
	});
</script>

<svelte:head>
	<title>{t.title} · {i.t.common.brand.pageTitle}</title>
</svelte:head>

<PageHeader title={fresh ? t.fresh.title : (data.name ?? t.title)} front>
	{#snippet meta()}
		<p class="status"><i aria-hidden="true"></i>{facts.join(' · ')}</p>
		{#if fresh}<p class="lead">{t.fresh.body}</p>{/if}
	{/snippet}
	{#snippet actions()}
		{#if fresh}
			<a class="btn primary" href="/usuarios?nova=1" data-key="a" data-safe>{t.fresh.person}</a>
			<a class="btn" href="/provedores/novo">{t.fresh.provider}</a>
		{/if}
	{/snippet}
</PageHeader>

{#if failed}<div class="banner warn" role="status"><Icon name="alert" /><p>{fmt(t.noAnswer, { time: f.formatClock(data.fetchedAt) })}</p></div>{/if}

{#if !fresh || alerts.length > 0}
	<Panel id="attention" title={t.attention} count={alerts.length || undefined}>
		{#if alerts.length === 0}
			<p>{t.nothing}</p>
		{:else}
			<Rows shape="say">
				{#each alerts as a (a.id)}
					<Row>
						{#snippet icon()}<Disc icon={a.icon ?? 'alert'} tone={a.tone} />{/snippet}
						{#each a.name ? parts(a.text) : [{ text: a.text }] as w, n (n)}{#if 'text' in w}{w.text}{:else}<a class="who" href={a.href}>{a.name}</a>{/if}{/each}
						{#snippet end()}
							{#if a.unlock}
								<form method="POST" action="?/unlock" use:enhance={withToast()}>
									<input type="hidden" name="user" value={a.unlock} />
									<button class="btn small" type="submit" data-key="u" data-confirm="tap">{t.alerts.unlock}</button>
								</form>
							{:else if a.cta}<a class="btn small" href={a.href}>{a.cta}</a>{/if}
						{/snippet}
					</Row>
				{/each}
			</Rows>
		{/if}
	</Panel>
{/if}

{#if !fresh}
	<Panel id="server" title={t.server}>
		<ul class="figures">
			{#each figures as x (x.id)}<li><b>{f.formatInt(x.n)}</b> <span>{f.plural(x.forms, x.n)}</span></li>{/each}
		</ul>
		<p>{f.plural(t.failures, s.loginFailures24h)}</p>
	</Panel>

	<Panel id="changes" title={t.changes.title} link={{ href: '/auditoria?escopo=access', label: t.changes.all }}>
		{#if data.changes === null}
			<p>{t.changes.unavailable}</p>
		{:else if data.changes.length === 0}
			<p>{data.scanned === null ? t.changes.empty : f.plural(t.changes.emptyRecent, data.scanned)}</p>
		{:else}
			<Rows shape="log">
				{#each data.changes as e (e.id)}
					{@const words = sentenceOf(e, data.names, i.t)}
					<Row data-copy={String(e.id)} opens={aboutOf(words) !== undefined}>
						{#snippet when()}<time datetime={e.createdAt} title={f.formatDateTime(e.createdAt)}>{f.formatLogWhen(e.createdAt)}</time>{/snippet}
						{#snippet icon()}<AuditDisc row={e} names={data.names} />{/snippet}
						<Sentence {words} />
					</Row>
				{/each}
			</Rows>
		{/if}
	</Panel>
{/if}

<style>
	.who {
		font-weight: 600;
	}
	.status {
		display: flex;
		align-items: baseline;
		gap: 9px;
		font: 12.5px/1.6 var(--font-mono);
		letter-spacing: 0;
	}
	.status i {
		flex: none;
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: var(--color-success);
		transform: translateY(-1px);
	}
	.lead {
		font-size: 15px;
	}
	.figures {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 12px;
		margin: 0;
		padding: 2px var(--inset) 14px;
		list-style: none;
	}
	.figures b {
		display: block;
		font-size: 22px;
		line-height: 1.25;
		font-weight: 640;
		letter-spacing: -0.02em;
		font-variant-numeric: tabular-nums;
	}
	.figures span {
		color: var(--ink-3);
	}
	@media (max-width: 719px) {
		.figures {
			grid-template-columns: 1fr 1fr;
		}
	}
</style>
