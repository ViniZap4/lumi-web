<script lang="ts">
	// Trusted servers (SPEC-ENTERPRISE §14, wave E6). Approve by typed fingerprint, change, revoke by
	// typed address, re-pin by typed key and fingerprint; an unverified pending key is shown, never offered for a pin.
	import { page } from '$app/state';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import Facts from '#lib/components/Facts.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Panel from '#lib/components/Panel.svelte';
	import Row from '#lib/components/Row.svelte';
	import Rows from '#lib/components/Rows.svelte';
	import StatePill from '#lib/components/StatePill.svelte';
	import TrustFields from '#lib/components/TrustFields.svelte';
	import TrustHealth from '#lib/components/TrustHealth.svelte';
	import { fmt } from '#lib/i18n/format.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import { lineHref, openedIn, plainClick } from '#lib/opened.ts';
	import { fingerprintShape, hostOf, normalizeKey, type Trust } from '#lib/trust.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const i = i18n();
	const t = $derived(i.t.trust);
	const f = $derived(i.f);

	let approveOpen = $state(false);
	let approveUrl = $state('');
	let approveFp = $state('');
	let approveKey = $state('');
	let target = $state<Trust | null>(null);
	let editOpen = $state(false);
	let revokeOpen = $state(false);
	let repinOpen = $state(false);
	let repinKey = $state('');
	let repinFp = $state('');

	const approveReady = $derived(approveUrl.trim() !== '' && fingerprintShape(approveFp) && normalizeKey(approveKey) !== null);
	const repinReady = $derived(!!normalizeKey(repinKey) && fingerprintShape(repinFp));

	function openApprove() {
		approveUrl = '';
		approveFp = '';
		approveKey = '';
		approveOpen = true;
	}
	function openRepin(tr: Trust) {
		target = tr;
		// Never prefilled: both values come from the other side's admin, over a separate channel (§14.4).
		repinKey = '';
		repinFp = '';
		repinOpen = true;
	}
	const nameOf = (tr: Trust) => tr.orgName || hostOf(tr.url);
	/** The line open in place: one at a time (`lib/opened.ts`). */
	let opened = $state(openedIn(page.url));
	function toggle(e: MouseEvent, id: string, isOpen: boolean) {
		if (!plainClick(e)) return;
		e.preventDefault();
		opened = isOpen ? null : id;
	}
	const list = (items: readonly string[] | null, none: string) => (items ? items.join(', ') || '—' : none);
	const factsOf = (tr: Trust) => [
		{ label: t.self.url, value: tr.url, mono: true },
		{ label: t.self.fingerprint, value: tr.fingerprint, mono: true },
		{ label: t.cols.level, value: t.levels[tr.level] },
		{ label: t.cols.links, value: f.formatInt(tr.links) },
		{ label: t.cols.expires, value: tr.expiresAt ? f.formatDate(tr.expiresAt) : t.never },
		{ label: t.cols.ceiling, value: list(tr.ceiling, t.noCeiling), mono: tr.ceiling !== null },
		{ label: t.cols.subjects, value: list(tr.allowedSubjects, t.allSubjects), mono: tr.allowedSubjects !== null },
		...(tr.previousFingerprint && tr.previousUntil ? [{ label: fmt(t.previousKey, { when: f.formatDate(tr.previousUntil) }), value: tr.previousFingerprint, mono: true }] : [])
	];
	const pill = (s: Trust['status']) => (s === 'active' ? 'active' : s === 'revoked' ? 'severed' : 'locked');
</script>

<svelte:head>
	<title>{t.title} · {i.t.common.brand.pageTitle}</title>
</svelte:head>

<PageHeader title={t.title} subtitle={t.subtitle}>
	{#snippet actions()}
		{#if data.available}
			<button class="btn" type="button" data-key="a" data-opens-confirm onclick={openApprove}>{t.add}</button>
		{/if}
	{/snippet}
</PageHeader>

{#if !data.available}
	<EmptyState title={t.unavailableTitle} description={t.unavailableDesc} />
{:else}
	<Panel id="trust-self-title" title={t.self.title}>
		<Facts items={[...(data.self.url ? [{ label: t.self.url, value: data.self.url, mono: true }] : []), { label: t.self.fingerprint, value: data.self.fingerprint, mono: true }]} />
		<p>{t.self.hint}</p>
	</Panel>

	<Panel id="trust-list" title={t.list} count={data.trusts.length || undefined}>
		{#if data.trusts.length === 0}
			<p>{t.emptyTitle}. {t.emptyDesc}</p>
		{:else}
			<Rows cols={[t.cols.server, i.t.tokens.cols.state, t.cols.links, i.t.tokens.cols.actions]} end="actions">
				{#each data.trusts as tr (tr.id)}
					{@const live = tr.status !== 'revoked'}
					{@const isOpen = opened === tr.id}
					{@const pending = live && !!tr.pendingFingerprint}
					<Row opens label={nameOf(tr)} data-copy={tr.id} actions={live ? [{ label: t.revoke, key: 'd', danger: true, run: () => { target = tr; revokeOpen = true; } }] : []}>
						{#snippet icon()}<span class="glyph"><Icon name="server" /></span>{/snippet}
						<a class="row-link row-open" href={lineHref(page.url, tr.id, isOpen)} data-open aria-expanded={isOpen} aria-controls={isOpen ? `line-${tr.id}` : undefined} title={tr.url} onclick={(e) => toggle(e, tr.id, isOpen)}>{nameOf(tr)}</a>
						{#snippet value()}<StatePill state={pill(tr.status)} label={t.states[tr.status]} />{/snippet}
						{#snippet why()}{#if pending}<span class="one alert">{t.pending.label}{tr.linksKeyMismatch > 0 ? ` · ${f.plural(t.stopped, tr.linksKeyMismatch)}` : ''}</span>{:else if tr.linksKeyMismatch > 0}<span class="one warn">{f.plural(t.stopped, tr.linksKeyMismatch)}</span>{:else}<span class="one">{f.plural(t.linkCount, tr.links)}</span>{/if}{/snippet}
					</Row>
					{#if isOpen}
						<tr data-part>
							<td colspan="4"><div class="detail" id="line-{tr.id}">
								{#if tr.pendingFingerprint && live}
									<div class="banner alert" role="note">
										<Icon name="alert" />
										<div>
											<p><strong>{t.pending.label}</strong> <span class="mono">{tr.pendingFingerprint}</span></p>
											<p>{fmt(t.pending.body, { when: tr.pendingAt ? f.formatDateTime(tr.pendingAt) : '—' })}</p>
										</div>
									</div>
								{/if}
								{#if tr.linksKeyMismatch > 0}<p class="warn">{f.plural(t.keyMismatch, tr.linksKeyMismatch)}</p>{/if}
								<Facts items={factsOf(tr)} />
								{#if live}
									<div class="row">
										<button class="btn small" type="button" data-opens-confirm onclick={() => { target = tr; editOpen = true; }}>{t.edit}</button>
										<button class="btn small" type="button" data-opens-confirm onclick={() => openRepin(tr)}>{t.repin}</button>
									</div>
								{/if}
							</div></td>
						</tr>
					{/if}
				{/each}
			</Rows>
		{/if}
	</Panel>

	<TrustHealth rows={data.health} books={data.books} />

	<ConfirmDialog bind:open={approveOpen} title={t.form.approveTitle} action="?/approve" confirmLabel={t.form.approve} ready={approveReady}>
		<div class="field">
			<label for="ta-url">{t.form.url}</label>
			<input id="ta-url" name="url" type="url" bind:value={approveUrl} required autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="512" />
			<small class="muted">{t.form.urlHint}</small>
		</div>
		<div class="field">
			<label for="ta-fp">{t.form.fingerprint}</label>
			<input id="ta-fp" name="fingerprint" class="mono" bind:value={approveFp} required autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="64" />
			<small class="muted">{t.form.fingerprintHint}</small>
		</div>
		<div class="field">
			<label for="ta-key">{t.form.publicKey}</label>
			<input id="ta-key" name="public_key" class="mono" bind:value={approveKey} autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="80" />
			<small class="muted">{t.form.publicKeyHint}</small>
		</div>
		{#key approveOpen}
			<TrustFields trust={null} peer={approveUrl.trim()} uid="ta" />
		{/key}
	</ConfirmDialog>

	{#if target}
		{#key target.id}
			<ConfirmDialog bind:open={editOpen} title={fmt(t.form.editTitle, { host: hostOf(target.url) })} action="?/update"
				fields={{ trust: target.id }} confirmLabel={t.form.save}>
				<TrustFields trust={target} peer={target.url} uid="te" />
			</ConfirmDialog>
			<ConfirmDialog bind:open={revokeOpen} title={fmt(t.revokeDialog.title, { host: hostOf(target.url) })} action="?/revoke"
				fields={{ trust: target.id }} confirmLabel={t.revoke} danger requireText={hostOf(target.url)} requireLabel={t.revokeDialog.typeLabel}>
				<p>{t.revokeDialog.body}</p>
			</ConfirmDialog>
			<ConfirmDialog bind:open={repinOpen} title={fmt(t.repinDialog.title, { host: hostOf(target.url) })} action="?/repin"
				fields={{ trust: target.id }} confirmLabel={t.repin} danger ready={repinReady}>
				<p>{t.repinDialog.body}</p>
				{#if target.pendingFingerprint}
					<p class="banner alert" role="note"><Icon name="alert" /> {t.pending.label}: <span class="mono">{target.pendingFingerprint}</span></p>
				{/if}
				<div class="field">
					<label for="tr-key">{t.repinDialog.key}</label>
					<input id="tr-key" name="public_key" class="mono" bind:value={repinKey} required autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="80" />
				</div>
				<div class="field">
					<label for="tr-fp">{t.repinDialog.fingerprint}</label>
					<input id="tr-fp" name="fingerprint" class="mono" bind:value={repinFp} required autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="64" />
					<small class="muted">{t.form.fingerprintHint}</small>
				</div>
			</ConfirmDialog>
		{/key}
	{/if}
{/if}

<style>
	/* The facts keep the columns of the panel. */
	.detail {
		margin-inline: calc(var(--inset) * -1);
		scroll-margin-top: 130px;
	}
	.detail > :is(p, .row, .banner) {
		margin: 6px var(--inset);
	}
	.one.alert {
		color: var(--color-error);
	}
	.warn {
		color: var(--color-warning);
	}
</style>
