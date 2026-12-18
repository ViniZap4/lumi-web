<script lang="ts">
	// Trusted servers (SPEC-ENTERPRISE §14, wave E6). Approve by typed fingerprint, change, revoke by
	// typed address, re-pin by typed key and fingerprint; an unverified pending key is shown, never offered for a pin.
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import StatePill from '#lib/components/StatePill.svelte';
	import TrustFields from '#lib/components/TrustFields.svelte';
	import TrustHealth from '#lib/components/TrustHealth.svelte';
	import { fmt } from '#lib/i18n/format.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import { fingerprintShape, healthOf, hostOf, normalizeKey, type Trust } from '#lib/trust.ts';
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

<PageHeader eyebrow={t.eyebrow} title={t.title} subtitle={t.subtitle}>
	{#snippet actions()}
		<a class="btn small ghost" href="/federacoes"><Icon name="globe" size={14} /> {t.backToFederations}</a>
		{#if data.available}
			<button class="btn small primary" type="button" onclick={openApprove}><Icon name="plus" size={14} /> {t.add}</button>
		{/if}
	{/snippet}
</PageHeader>

{#if !data.available}
	<div class="table-card"><EmptyState icon="shield" title={t.unavailableTitle} description={t.unavailableDesc} /></div>
{:else}
	<section class="block" aria-labelledby="trust-self-title">
		<h2 id="trust-self-title">{t.self.title}</h2>
		<div class="facts-grid">
			{#if data.self.url}<div class="fact"><span class="k">{t.self.url}</span><span class="v mono">{data.self.url}</span></div>{/if}
			<div class="fact"><span class="k">{t.self.fingerprint}</span><span class="v mono fp">{data.self.fingerprint}</span></div>
		</div>
		<p class="muted hint">{t.self.hint}</p>
	</section>

	<div class="table-card">
		{#if data.trusts.length === 0}
			<EmptyState icon="shield" title={t.emptyTitle} description={t.emptyDesc} />
		{:else}
			<div class="table-scroll">
				<table class="table">
					<thead>
						<tr>
							<th scope="col">{t.cols.server}</th>
							<th scope="col">{t.cols.level}</th>
							<th scope="col">{t.cols.ceiling}</th>
							<th scope="col">{t.cols.subjects}</th>
							<th scope="col">{t.cols.expires}</th>
							<th scope="col" class="num">{t.cols.links}</th>
							<th scope="col">{t.cols.state}</th>
							<th scope="col"><span class="sr-only">{t.cols.actions}</span></th>
						</tr>
					</thead>
					<tbody>
						{#each data.trusts as tr (tr.id)}
							{@const live = tr.status !== 'revoked'}
							<tr data-copy={tr.id} class:dim={!live}>
								<td class="primary">
									<span>
										{tr.orgName || hostOf(tr.url)}
										<span class="sub mono">{tr.url}</span>
										<span class="sub mono fp">{tr.fingerprint}</span>
										{#if tr.previousFingerprint && tr.previousUntil}
											<span class="sub">{fmt(t.previousKey, { when: f.formatDate(tr.previousUntil), fp: tr.previousFingerprint })}</span>
										{/if}
										{#if tr.linksKeyMismatch > 0}
											<span class="sub warn">{fmt(t.keyMismatch, { n: f.formatInt(tr.linksKeyMismatch) })}</span>
										{/if}
									</span>
									{#if tr.pendingFingerprint && live}
										<div class="banner alert pending" role="note">
											<Icon name="alert" />
											<div>
												<p><strong>{t.pending.label}</strong> <span class="mono">{tr.pendingFingerprint}</span></p>
												<p>{fmt(t.pending.body, { when: tr.pendingAt ? f.formatDateTime(tr.pendingAt) : '—' })}</p>
											</div>
										</div>
									{/if}
								</td>
								<td data-label={t.cols.level}>{t.levels[tr.level]}</td>
								<td data-label={t.cols.ceiling} class="mono small">{tr.ceiling ? tr.ceiling.join(', ') || '—' : t.noCeiling}</td>
								<td data-label={t.cols.subjects} class="mono small">{tr.allowedSubjects ? tr.allowedSubjects.join(', ') || '—' : t.allSubjects}</td>
								<td data-label={t.cols.expires} title={tr.expiresAt ? f.formatDateTime(tr.expiresAt) : ''}>{tr.expiresAt ? f.formatDate(tr.expiresAt) : t.never}</td>
								<td data-label={t.cols.links} class="num">{f.formatInt(tr.links)}</td>
								<td data-label={t.cols.state}><StatePill state={pill(tr.status)} label={t.states[tr.status]} /></td>
								<td class="actions">
									{#if live}
										<button class="btn small" type="button" onclick={() => { target = tr; editOpen = true; }}>{t.edit}</button>
										<button class="btn small" type="button" onclick={() => openRepin(tr)}>{t.repin}</button>
										<button class="btn small danger" type="button" data-key="d" data-opens-confirm
											onclick={() => { target = tr; revokeOpen = true; }}>{t.revoke}</button>
									{/if}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	</div>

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
	.hint {
		margin: 0.4rem 0 0;
		font-size: 0.85rem;
	}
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
	.small {
		font-size: 0.8rem;
	}
</style>
