<script lang="ts">
	import { onMount } from 'svelte';
	import { invalidate } from '$app/navigation';
	import { fmt } from '#lib/i18n/format.ts';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import { actionLabel, actorOf, targetOf } from '#lib/audit.ts';
	import { daysUntil, shortId } from '#lib/format.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const i = i18n();
	const t = $derived(i.t.overview);
	const f = $derived(i.f);

	const s = $derived(data.status);
	const days = $derived(daysUntil(s.token.expiresAt, data.fetchedAt));
	const uptime = $derived(f.formatDuration(data.fetchedAt - Date.parse(s.startedAt)));
	const people = $derived(new Map(data.people));
	const books = $derived(new Map(data.books));
	const nameOf = (id: string) => people.get(id) ?? fmt(i.t.components.feed.user, { id: shortId(id) });
	const summary = $derived(
		`${fmt(t.summary, { people: f.plural(t.people, s.users - s.usersDisabled), books: f.plural(t.books, s.vaults), notes: f.plural(t.notes, s.notes) })} ${fmt(t.server, { uptime, ms: f.formatMs(s.dbLatencyMs) })}`
	);

	type Alert = { id: string; tone: 'alert' | 'warn' | 'neutral'; text: string; href?: string; cta?: string };
	const alerts = $derived.by(() => {
		const out: Alert[] = [];
		if (s.schemaDirty) {
			out.push({ id: 'schema', tone: 'alert', text: fmt(t.alerts.dirty, { version: s.schemaVersion }) });
		} else if (s.pendingMigrations > 0) {
			out.push({ id: 'schema', tone: 'warn', text: f.plural(t.alerts.pending, s.pendingMigrations, { version: s.schemaVersion }) });
		} else if (s.pendingMigrations < 0) {
			out.push({ id: 'schema', tone: 'warn', text: t.alerts.pendingUnknown });
		}
		// A password session lasts at most 12 h by design: only terminal tokens get the "renew it" alert.
		if (s.token.kind === 'token' && days < 7) {
			out.push({ id: 'token', tone: days < 1 ? 'alert' : 'warn', text: fmt(t.alerts.tokenExpires, { name: s.token.name, when: f.formatRelative(s.token.expiresAt) }), href: '/tokens', cta: i.t.nav.items.tokens });
		}
		for (const u of data.locked) {
			out.push({ id: u.id, tone: 'neutral', text: f.plural(t.alerts.lockedOne, u.failedLogins, { name: u.name }), href: `/usuarios/${u.id}`, cta: t.alerts.viewPerson });
		}
		const more = s.usersLocked - data.locked.length;
		if (more > 0) {
			out.push({ id: 'locked', tone: 'neutral', text: f.plural(data.locked.length ? t.alerts.lockedMore : t.alerts.locked, more), href: '/usuarios?estado=locked', cta: t.alerts.viewAccounts });
		}
		if (s.loginFailures24h >= 20) {
			out.push({ id: 'failures', tone: 'alert', text: fmt(t.alerts.failures, { n: f.formatInt(s.loginFailures24h) }), href: '/auditoria?acao=auth.login_failed', cta: t.alerts.viewFailures });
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

<PageHeader title={t.title} subtitle={summary} />

{#if failed}<p class="banner warn" role="status">{fmt(t.noAnswer, { time: f.formatClock(data.fetchedAt) })}</p>{/if}

<section class="block" aria-labelledby="attention">
	<h2 id="attention">{t.attention}</h2>
	{#if alerts.length === 0}
		<p class="muted">{t.nothing}</p>
	{:else}
		<table class="table">
			<tbody>
				{#each alerts as a (a.id)}
					<tr>
						<td class="wide {a.tone}">{#if a.href}<a class="row-link" href={a.href}>{a.text}</a>{:else}{a.text}{/if}</td>
						<td class="end muted">{a.cta ?? ''}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	{/if}
</section>

<section class="block" aria-labelledby="changes">
	<div class="card-head">
		<h2 id="changes">{t.changes.title}</h2>
		<a href="/auditoria">{t.changes.all}</a>
	</div>
	{#if data.changes === null}
		<p class="muted">{t.changes.unavailable}</p>
	{:else if data.changes.length === 0}
		<p class="muted">{data.scanned === null ? t.changes.empty : f.plural(t.changes.emptyRecent, data.scanned)}</p>
	{:else}
		<table class="table">
			<tbody>
				{#each data.changes as e (e.id)}
					{@const book = e.vaultId ? (books.get(e.vaultId) ?? fmt(i.t.components.feed.vault, { id: shortId(e.vaultId) })) : ''}
					{@const extra = e.subject ? '' : targetOf(e)}
					{@const by = e.by ? nameOf(e.by) : e.credential ? fmt(i.t.auditLabels.actor.adminNamed, { name: e.credential }) : actorOf(e, i.t)}
					<tr data-copy={String(e.id)}>
						<td class="wide">
							<strong>{actionLabel(e.action, i.t)}</strong>
							{#if e.vaultId}<a href="/cofres/{e.vaultId}">{book}</a>{/if}
							{#if e.subject}<a href="/usuarios/{e.subject}">{nameOf(e.subject)}</a>{/if}
							{#if extra}<span class="muted">{extra}</span>{/if}
							{#if by}<span class="muted">{fmt(t.changes.by, { name: by })}</span>{/if}
						</td>
						<td class="end muted" title={f.formatDateTime(e.createdAt)}>{f.formatRelative(e.createdAt)}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	{/if}
</section>

<style>
	.end {
		text-align: right;
		white-space: nowrap;
	}
	.warn,
	.warn .row-link {
		color: var(--color-warning);
	}
	.alert,
	.alert .row-link {
		color: var(--color-error);
	}
	strong {
		font-weight: 540;
	}
	.wide > :is(a, span) {
		margin-left: 0.4rem;
	}
	.wide > .row-link {
		margin-left: 0;
	}
</style>
