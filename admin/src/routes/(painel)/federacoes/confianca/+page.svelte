<script lang="ts">
	// Trusted servers (SPEC-ENTERPRISE §14, wave E6). Approve by typed fingerprint, change, revoke by
	// typed address, re-pin by typed key and fingerprint; an unverified pending key is shown, never offered for a pin.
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
			<Rows shape="say">
				{#each data.trusts as tr (tr.id)}
					{@const live = tr.status !== 'revoked'}
					<Row label={tr.orgName || hostOf(tr.url)} data-copy={tr.id} actions={live ? [
						{ label: t.edit, run: () => { target = tr; editOpen = true; } },
						{ label: t.repin, run: () => openRepin(tr) },
						{ label: t.revoke, key: 'd', danger: true, run: () => { target = tr; revokeOpen = true; } }
					] : []}>
						{#snippet icon()}<span class="glyph"><Icon name="server" /></span>{/snippet}
						<strong>{tr.orgName || hostOf(tr.url)}</strong><StatePill state={pill(tr.status)} label={t.states[tr.status]} />
						<span class="sub line mono">{tr.url}</span>
						<span class="sub line mono fp">{tr.fingerprint}</span>
						<span class="sub line">{t.cols.level}: {t.levels[tr.level]} · {t.cols.links}: {f.formatInt(tr.links)} · <span title={tr.expiresAt ? f.formatDateTime(tr.expiresAt) : undefined}>{t.cols.expires}: {tr.expiresAt ? f.formatDate(tr.expiresAt) : t.never}</span></span>
						<span class="sub line">{t.cols.ceiling}: {#if tr.ceiling}<span class="mono">{tr.ceiling.join(', ') || '—'}</span>{:else}{t.noCeiling}{/if} · {t.cols.subjects}: {#if tr.allowedSubjects}<span class="mono">{tr.allowedSubjects.join(', ') || '—'}</span>{:else}{t.allSubjects}{/if}</span>
						{#if tr.previousFingerprint && tr.previousUntil}
							<span class="sub line">{fmt(t.previousKey, { when: f.formatDate(tr.previousUntil), fp: tr.previousFingerprint })}</span>
						{/if}
						{#if tr.linksKeyMismatch > 0}
							<span class="sub line warn">{f.plural(t.keyMismatch, tr.linksKeyMismatch)}</span>
						{/if}
						{#if tr.pendingFingerprint && live}
							<div class="banner alert pending" role="note">
								<Icon name="alert" />
								<div>
									<p><strong>{t.pending.label}</strong> <span class="mono">{tr.pendingFingerprint}</span></p>
									<p>{fmt(t.pending.body, { when: tr.pendingAt ? f.formatDateTime(tr.pendingAt) : '—' })}</p>
								</div>
							</div>
						{/if}
					</Row>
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
	.fp {
		letter-spacing: 0.04em;
	}
	.pending {
		margin: 0.5rem 0 0;
		font-size: 0.85rem;
	}
	.warn {
		color: var(--color-warning);
	}
</style>
