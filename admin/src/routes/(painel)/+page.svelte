<script lang="ts">
	import { onMount } from 'svelte';
	import { invalidate } from '$app/navigation';
	import { fmt } from '#lib/i18n/format.ts';
	import AuditFeed from '#lib/components/AuditFeed.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import StatCard from '#lib/components/StatCard.svelte';
	import { daysUntil } from '#lib/format.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const i = i18n();
	const t = $derived(i.t.overview);
	const f = $derived(i.f);

	const s = $derived(data.status);
	const days = $derived(daysUntil(s.token.expiresAt, data.fetchedAt));
	const uptime = $derived(f.formatDuration(data.fetchedAt - Date.parse(s.startedAt)));
	const dbTone = $derived(s.dbLatencyMs < 25 ? 'ok' : s.dbLatencyMs < 250 ? 'warn' : 'alert');
	const failTone = $derived(s.loginFailures24h >= 20 ? 'alert' : s.loginFailures24h > 0 ? 'warn' : 'ok');
	const maxBytes = $derived(Math.max(1, ...(data.top ?? []).map((v) => v.crdtBytes)));
	const live = $derived(s.wsConnections + s.feedConnections);

	type Alert = { tone: 'alert' | 'warn'; text: string; href?: string; cta?: string };
	const alerts = $derived.by(() => {
		const out: Alert[] = [];
		if (s.schemaDirty) {
			out.push({ tone: 'alert', text: fmt(t.alerts.dirty, { version: s.schemaVersion }) });
		} else if (s.pendingMigrations > 0) {
			out.push({ tone: 'warn', text: f.plural(t.alerts.pending, s.pendingMigrations, { version: s.schemaVersion }) });
		} else if (s.pendingMigrations < 0) {
			out.push({ tone: 'warn', text: t.alerts.pendingUnknown });
		}
		// A password session lasts at most 12 h by design: only terminal tokens get the "renew it" alert.
		if (s.token.kind === 'token' && days < 7) {
			out.push({ tone: days < 1 ? 'alert' : 'warn', text: fmt(t.alerts.tokenExpires, { name: s.token.name, when: f.formatRelative(s.token.expiresAt) }), href: '/tokens', cta: i.t.nav.items.tokens });
		}
		if (s.usersLocked > 0) {
			out.push({ tone: 'warn', text: f.plural(t.alerts.locked, s.usersLocked), href: '/usuarios?estado=locked', cta: t.alerts.viewAccounts });
		}
		if (s.loginFailures24h >= 20) {
			out.push({ tone: 'alert', text: fmt(t.alerts.failures, { n: f.formatInt(s.loginFailures24h) }), href: '/auditoria?acao=auth.login_failed', cta: t.alerts.viewFailures });
		}
		if (s.dbLatencyMs >= 250) {
			out.push({ tone: 'warn', text: fmt(t.alerts.slowDb, { ms: f.formatMs(s.dbLatencyMs) }) });
		}
		return out;
	});

	let refreshing = $state(false);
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

<PageHeader eyebrow={t.eyebrow} title={t.title} subtitle={t.subtitle}>
	{#snippet actions()}
		<span class="live" class:failed role="status" aria-live="polite">
			<span class="pulse" class:fast={refreshing} aria-hidden="true"></span>
			{failed ? t.noAnswer : t.live}
			<small>· {f.formatClock(data.fetchedAt)}</small>
		</span>
		<button class="btn small" type="button" onclick={refresh} disabled={refreshing}>
			<Icon name="refresh" size={15} /> {t.refresh}
		</button>
	{/snippet}
</PageHeader>

{#each alerts as a (a.text)}
	<div class="banner {a.tone}" role={a.tone === 'alert' ? 'alert' : undefined}>
		<Icon name="alert" size={18} />
		<p>{a.text}</p>
		{#if a.href}<a class="btn small" href={a.href}>{a.cta}</a>{/if}
	</div>
{/each}

<section class="hero" aria-labelledby="hero-title">
	<div>
		<p class="kicker">{fmt(t.hero.uptime, { uptime, since: f.formatDateTime(s.startedAt) })}</p>
		<h2 id="hero-title">
			{fmt(t.hero.summary, { people: f.plural(t.hero.people, s.users), books: f.plural(t.hero.books, s.vaults), notes: f.plural(t.hero.notes, s.notes) })}
		</h2>
		<p class="sub">
			{fmt(t.hero.crdt, { bytes: f.formatBytes(s.crdtBytes), live: f.plural(t.hero.liveConnections, live) })}
		</p>
	</div>
	<ul class="chips" aria-label={t.hero.health}>
		<li class={dbTone}><Icon name="database" size={15} /> {fmt(t.hero.db, { ms: f.formatMs(s.dbLatencyMs) })}</li>
		<li class={s.schemaDirty ? 'alert' : s.pendingMigrations !== 0 ? 'warn' : 'ok'}>
			<Icon name="shield" size={15} /> {fmt(t.hero.schema, { version: s.schemaVersion })}{s.schemaDirty ? t.hero.dirty : ''}
		</li>
		<li><Icon name="server" size={15} /> {s.version}</li>
		<li><Icon name="info" size={15} /> {s.goVersion}</li>
	</ul>
</section>

<div class="stats">
	<StatCard label={t.stats.users} icon="users" value={f.formatInt(s.users)} href="/usuarios"
		hint={s.usersDisabled || s.usersLocked ? `${f.plural(t.stats.disabled, s.usersDisabled)} · ${f.plural(t.stats.lockedCount, s.usersLocked)}` : t.stats.allActive}
		tone={s.usersLocked > 0 ? 'warn' : 'neutral'} />
	<StatCard label={t.stats.sessions} icon="activity" value={f.formatInt(s.sessions)} href="/sessoes" hint={fmt(t.stats.logins24h, { n: f.formatInt(s.logins24h) })} />
	<StatCard label={t.stats.failures} icon="lock" value={f.formatInt(s.loginFailures24h)} href="/auditoria?acao=auth.login_failed"
		hint={t.stats.last24h} tone={failTone === 'ok' ? 'neutral' : failTone} />
	<StatCard label={t.stats.vaults} icon="vault" value={f.formatInt(s.vaults)} href="/cofres" hint={fmt(t.stats.notesHint, { n: f.formatInt(s.notes) })} />
	<StatCard label={t.stats.crdt} icon="database" value={f.formatBytes(s.crdtBytes)} hint={t.stats.crdtHint} />
	<StatCard label={t.stats.live} icon="plug" value={f.formatInt(live)} hint={fmt(t.stats.liveHint, { ws: f.formatInt(s.wsConnections), feeds: f.formatInt(s.feedConnections) })} />
	<StatCard label={t.stats.invites} icon="mail" value={f.formatInt(s.invitesActive)} href="/convites" />
	<StatCard label={t.stats.federations} icon="globe" value={f.formatInt(s.federations)} href="/federacoes" />
</div>

<div class="grid-2">
	<section class="card">
		<div class="card-head">
			<h2>{t.top.title}</h2>
			<a href="/cofres">{t.top.all}</a>
		</div>
		{#if data.top === null}
			<p class="muted">{t.top.unavailable}</p>
		{:else if data.top.length === 0}
			<EmptyState icon="vault" title={t.top.emptyTitle} description={t.top.emptyDesc} />
		{:else}
			<ol class="bars">
				{#each data.top as v (v.id)}
					<li>
						<div class="bar-head">
							<a href="/cofres/{v.id}" class="mono">{v.slug}</a>
							<span class="muted">{fmt(t.top.bytesNotes, { bytes: f.formatBytes(v.crdtBytes), notes: f.plural(t.top.notes, v.notes) })}</span>
						</div>
						<div class="bar" aria-hidden="true"><span style:width="{Math.max(2, (v.crdtBytes / maxBytes) * 100)}%"></span></div>
					</li>
				{/each}
			</ol>
			{#if data.topPartial}<p class="hint">{t.top.partial}</p>{/if}
		{/if}
	</section>

	<section class="card">
		<div class="card-head">
			<h2>{t.recent.title}</h2>
			<a href="/auditoria">{t.recent.all}</a>
		</div>
		{#if data.recent === null}
			<p class="muted">{t.recent.unavailable}</p>
		{:else}
			<AuditFeed entries={data.recent} />
		{/if}
	</section>

	{#if data.locked && data.locked.length > 0}
		<section class="card">
			<div class="card-head">
				<h2>{t.lockedCard.title}</h2>
				<a href="/usuarios?estado=locked">{t.lockedCard.all}</a>
			</div>
			<ul class="plain">
				{#each data.locked as u (u.id)}
					<li>
						<a href="/usuarios/{u.id}">{u.username}</a>
						<span class="muted">{fmt(t.lockedCard.until, { failures: f.plural(t.lockedCard.failures, u.failedLogins), when: f.formatDateTime(u.lockedUntil) })}</span>
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	{#if data.failures && data.failures.length > 0}
		<section class="card">
			<div class="card-head">
				<h2>{t.failuresCard.title}</h2>
				<a href="/auditoria?acao=auth.login_failed">{t.failuresCard.all}</a>
			</div>
			<AuditFeed entries={data.failures} />
		</section>
	{/if}
</div>

<style>
	.live {
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
		padding: 0.25rem 0.7rem;
		border-radius: 999px;
		background: var(--soft-success);
		color: var(--color-success);
		font-size: 0.85rem;
		font-weight: 650;
	}
	.live small {
		color: var(--color-text-dim);
		font-weight: 500;
		font-variant-numeric: tabular-nums;
	}
	.live.failed {
		background: var(--soft-warning);
		color: var(--color-warning);
	}
	.pulse {
		position: relative;
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: currentColor;
	}
	.pulse::after {
		content: '';
		position: absolute;
		inset: 0;
		border-radius: 50%;
		background: currentColor;
		animation: ping 2s ease-out infinite;
	}
	.pulse.fast::after {
		animation-duration: 0.8s;
	}
	@keyframes ping {
		to {
			transform: scale(3);
			opacity: 0;
		}
	}
	.banner .btn {
		margin-left: auto;
	}
	.banner p {
		margin: 0;
		flex: 1;
	}
	.hero {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		justify-content: space-between;
		gap: 1rem 2rem;
		margin-bottom: 1rem;
		padding: 1.6rem 1.75rem;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-lg);
		background:
			radial-gradient(30rem 14rem at 90% 0%, var(--hero-glow), transparent 70%),
			linear-gradient(160deg, var(--color-surface-2), var(--color-surface));
		box-shadow: var(--shadow-1);
	}
	.kicker {
		margin: 0;
		font-size: 0.72rem;
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--color-accent);
	}
	.hero h2 {
		margin: 0.4rem 0 0;
		max-width: 30ch;
		font-size: clamp(1.3rem, 1rem + 1.2vw, 1.9rem);
		letter-spacing: -0.02em;
	}
	.sub {
		margin: 0.4rem 0 0;
		color: var(--color-text-dim);
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.chips li {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0.2rem 0.6rem;
		border-radius: 999px;
		border: 1px solid var(--color-border);
		background: var(--color-background);
		font-family: var(--font-mono);
		font-size: 0.78rem;
		color: var(--color-text-2);
	}
	.chips li.ok {
		color: var(--color-success);
		border-color: color-mix(in srgb, var(--color-success) 35%, transparent);
	}
	.chips li.warn {
		color: var(--color-warning);
		border-color: color-mix(in srgb, var(--color-warning) 40%, transparent);
	}
	.chips li.alert {
		color: var(--color-error);
		border-color: color-mix(in srgb, var(--color-error) 40%, transparent);
	}
	.stats {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(12.5rem, 1fr));
		gap: 0.75rem;
		margin-bottom: 1rem;
	}
	.bars {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}
	.bar-head {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 0.25rem 1rem;
		margin-bottom: 0.3rem;
		font-size: 0.88rem;
	}
	.bar {
		height: 6px;
		border-radius: 999px;
		background: var(--color-selected-bg);
		overflow: hidden;
	}
	.bar span {
		display: block;
		height: 100%;
		border-radius: inherit;
		background: linear-gradient(90deg, var(--color-primary), var(--color-secondary));
	}
	.plain {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.plain li {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 0.25rem 1rem;
		padding: 0.45rem 0;
	}
	.plain li + li {
		border-top: 1px solid var(--color-separator);
	}
	@media (max-width: 480px) {
		.stats {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
		.hero {
			padding: 1.2rem;
		}
	}
</style>
