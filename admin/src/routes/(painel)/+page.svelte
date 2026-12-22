<script lang="ts">
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import { invalidate } from '$app/navigation';
	import { fmt } from '#lib/i18n/format.ts';
	import AuditDisc from '#lib/components/AuditDisc.svelte';
	import Disc from '#lib/components/Disc.svelte';
	import Icon, { type IconName } from '#lib/components/Icon.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Sentence from '#lib/components/Sentence.svelte';
	import { sentenceOf } from '#lib/audit.ts';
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
	const facts = $derived([fmt(t.up, { uptime }), ...(fresh ? [] : [f.plural(t.people, active), f.plural(t.books, s.vaults), f.plural(t.notes, s.notes)])]);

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
		{#if fresh}
			<p class="lead">{t.fresh.body}</p>
			<div class="row first">
				<a class="btn primary" href="/usuarios?nova=1" data-key="a" data-safe>{t.fresh.person} <kbd aria-hidden="true">a</kbd></a>
				<a class="btn" href="/provedores/novo">{t.fresh.provider}</a>
			</div>
		{/if}
	{/snippet}
</PageHeader>

{#if failed}<div class="banner warn" role="status"><Icon name="alert" /><p>{fmt(t.noAnswer, { time: f.formatClock(data.fetchedAt) })}</p></div>{/if}

{#if !fresh || alerts.length > 0}
	<section class="block" aria-labelledby="attention">
		<h2 id="attention">{t.attention}</h2>
		{#if alerts.length === 0}
			<p class="muted">{t.nothing}</p>
		{:else}
			<table class="table lines">
				<tbody>
					{#each alerts as a (a.id)}
						{@const words = a.name ? parts(a.text) : [{ text: a.text }]}
						<tr>
							<td class="wide">
								<div class="said">
									<Disc icon={a.icon ?? 'alert'} tone={a.tone} />
									<span>{#snippet text()}{#each words as w, n (n)}{#if 'text' in w}{w.text}{:else}<b>{a.name}</b>{/if}{/each}{/snippet}{#if a.href}<a class="row-link quiet" href={a.href}>{@render text()}</a>{:else}{@render text()}{/if}</span>
								</div>
							</td>
							<td class="end muted">
								{#if a.unlock}
									<form method="POST" action="?/unlock" use:enhance={withToast()}>
										<input type="hidden" name="user" value={a.unlock} />
										<button class="btn ghost small" type="submit" data-key="u" data-confirm="tap">{t.alerts.unlock} <kbd aria-hidden="true">u</kbd></button>
									</form>
								{:else}{a.cta ?? ''}{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		{/if}
	</section>
{/if}

{#if !fresh}
	<section class="block" aria-labelledby="changes">
		<div class="card-head">
			<h2 id="changes">{t.changes.title}</h2>
			<a href="/auditoria?escopo=access">{t.changes.all}</a>
		</div>
		{#if data.changes === null}
			<p class="muted">{t.changes.unavailable}</p>
		{:else if data.changes.length === 0}
			<p class="muted">{data.scanned === null ? t.changes.empty : f.plural(t.changes.emptyRecent, data.scanned)}</p>
		{:else}
			<table class="table lines">
				<tbody>
					{#each data.changes as e (e.id)}
						<tr data-copy={String(e.id)}>
							<td class="wide"><div class="said"><AuditDisc row={e} names={data.names} /><span><Sentence words={sentenceOf(e, data.names, i.t)} /></span></div></td>
							<td class="end muted" title={f.formatDateTime(e.createdAt)}>{f.formatLogWhen(e.createdAt)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		{/if}
	</section>
{/if}

<style>
	.end {
		text-align: right;
		white-space: nowrap;
	}
	.end form {
		display: inline-block;
		margin-right: -8px;
	}
	.quiet,
	.said > span {
		font-weight: 400;
	}
	.said > span {
		min-width: 0;
	}
	b {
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
	.first {
		margin-top: 18px;
	}
</style>
