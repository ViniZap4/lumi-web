<script lang="ts">
	// The enterprise part of a book page (SPEC-ENTERPRISE §5–§7, §15.1): kind, read-only, grants and self-add.
	// Rendered only once the server has an organization. A personal book shows metadata only.
	import type { AdminVault } from '../admin.ts';
	import type { Grant, Group } from '../enterprise.ts';
	import { fmt } from '../i18n/format.ts';
	import { i18n } from '../i18n/use.ts';
	import ConfirmDialog from './ConfirmDialog.svelte';
	import EmptyState from './EmptyState.svelte';
	import Icon from './Icon.svelte';

	type Props = {
		vault: AdminVault;
		grants: Grant[] | null;
		groups: Group[];
		roles: { id: string; name: string }[];
		person: boolean;
	};
	let { vault, grants, groups, roles, person }: Props = $props();

	const i = i18n();
	const t = $derived(i.t.vaults.detail.access);
	const kinds = $derived(i.t.vaults.kinds);
	const personal = $derived(vault.kind === 'personal');
	const joinable = $derived(vault.kind === 'group' || vault.kind === 'org');

	let grantOpen = $state(false);
	let subject = $state<'group' | 'org'>('group');
	let removing = $state<Grant | null>(null);
	let removeOpen = $state(false);
	let kindOpen = $state(false);
	let nextKind = $state<'standard' | 'group' | 'org'>('standard');
	let joinOpen = $state(false);
	let roOpen = $state(false);

	function subjectName(g: Grant): string {
		if (g.subjectKind === 'org') return t.orgSubject;
		return g.group ? `${g.group.name} (${g.group.slug})` : t.otherGroup;
	}
	function openKind() {
		nextKind = vault.kind === 'group' || vault.kind === 'org' ? vault.kind : 'standard';
		kindOpen = true;
	}
</script>

<section class="block" aria-labelledby="book-access-title">
	<div class="card-head">
		<h2 id="book-access-title">{t.title}</h2>
		<a href="/acesso?cofre={vault.id}">{t.matrix}</a>
	</div>
	<div class="facts-grid">
		<div class="fact"><span class="k">{t.kind}</span><span class="v">{vault.kind ? kinds[vault.kind] : '—'}</span></div>
		{#if vault.group}
			<div class="fact"><span class="k">{t.ownerGroup}</span><span class="v">{vault.group.name} <small class="mono">{vault.group.slug}</small></span></div>
		{/if}
		<div class="fact"><span class="k">{t.readOnly}</span><span class="v">{vault.readOnly ? t.yes : t.no}</span></div>
	</div>

	{#if personal}
		<div class="banner" role="note"><Icon name="lock" /><p>{t.personal}</p></div>
	{:else}
		{#if !person}
			<div class="banner warn" role="note"><Icon name="info" /><p>{i.t.org.tokenNotice}</p></div>
		{/if}
		<div class="row tools">
			<button class="btn small primary" type="button" disabled={!person} onclick={() => { subject = 'group'; grantOpen = true; }}>
				<Icon name="plus" size={14} /> {t.addGrant}
			</button>
			<button class="btn small" type="button" disabled={vault.federation !== null} onclick={openKind}>{t.changeKind}</button>
			<button class="btn small" type="button" onclick={() => (roOpen = true)}>{vault.readOnly ? t.readOnlyClear : t.readOnlySet}</button>
			{#if joinable}
				<button class="btn small" type="button" disabled={!person} onclick={() => (joinOpen = true)}>{t.selfAdd}</button>
			{/if}
		</div>
		<div class="table-card">
			{#if grants === null}
				<p class="muted pad">{t.unavailable}</p>
			{:else if grants.length === 0}
				<EmptyState icon="lock" title={t.noGrants} description={t.noGrantsDesc} />
			{:else}
				<table class="table">
					<thead>
						<tr>
							<th scope="col">{t.subject}</th>
							<th scope="col">{t.role}</th>
							<th scope="col">{t.inherit}</th>
							<th scope="col"><span class="sr-only">{t.actions}</span></th>
						</tr>
					</thead>
					<tbody>
						{#each grants as g (g.id)}
							<tr data-copy={g.id}>
								<td class="primary">
									{#if g.subjectKind === 'group' && g.subjectId}
										<a class="row-link" href="/grupos/{g.subjectId}">{subjectName(g)}</a>
									{:else}{subjectName(g)}{/if}
								</td>
								<td data-label={t.role}>{g.role}</td>
								<td data-label={t.inherit}>{g.subjectKind === 'group' ? (g.noInherit ? t.noInheritShort : t.inheritShort) : '—'}</td>
								<td class="actions">
									<button class="btn small danger" type="button" data-key="d" data-opens-confirm
										onclick={() => { removing = g; removeOpen = true; }}>{t.removeGrant}</button>
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			{/if}
		</div>
	{/if}
</section>

{#if !personal}
	<ConfirmDialog bind:open={grantOpen} title={fmt(t.grantTitle, { slug: vault.slug })} action="?/grant" confirmLabel={t.grantConfirm}>
		<fieldset class="field">
			<legend class="label">{t.subject}</legend>
			<label class="check"><input type="radio" name="subject_kind" value="group" bind:group={subject} /> {t.groupSubject}</label>
			<label class="check"><input type="radio" name="subject_kind" value="org" bind:group={subject} /> {t.orgSubject}</label>
		</fieldset>
		{#if subject === 'group'}
			<div class="field">
				<label for="gr-group">{t.group}</label>
				<select id="gr-group" name="subject_id" required>
					{#each groups as g (g.id)}<option value={g.id}>{g.name} ({g.slug})</option>{/each}
				</select>
			</div>
			<label class="check"><input type="checkbox" name="no_inherit" /> {t.noInherit}</label>
		{/if}
		<div class="field">
			<label for="gr-role">{t.role}</label>
			<select id="gr-role" name="role_id" required>
				{#each roles as r (r.id)}<option value={r.id}>{r.name}</option>{/each}
			</select>
		</div>
		<p class="hint">{t.grantHint}</p>
	</ConfirmDialog>

	{#if removing}
		<ConfirmDialog bind:open={removeOpen} title={fmt(t.removeTitle, { subject: subjectName(removing) })} action="?/deleteGrant"
			fields={{ grant: removing.id }} confirmLabel={t.removeGrant} danger>
			<p>{t.removeBody}</p>
		</ConfirmDialog>
	{/if}

	<ConfirmDialog bind:open={kindOpen} title={fmt(t.kindTitle, { slug: vault.slug })} action="?/kind" confirmLabel={t.kindConfirm}
		ready={nextKind !== vault.kind}>
		<div class="field">
			<label for="bk-kind">{t.kind}</label>
			<select id="bk-kind" name="kind" bind:value={nextKind}>
				<option value="standard">{kinds.standard}</option>
				<option value="group">{kinds.group}</option>
				<option value="org">{kinds.org}</option>
			</select>
		</div>
		{#if nextKind === 'group'}
			<div class="field">
				<label for="bk-group">{t.ownerGroup}</label>
				<select id="bk-group" name="group_id" required>
					{#each groups as g (g.id)}<option value={g.id} selected={vault.group?.id === g.id}>{g.name} ({g.slug})</option>{/each}
				</select>
			</div>
		{/if}
		<p class="hint">{t.kindHint}</p>
	</ConfirmDialog>

	<ConfirmDialog bind:open={roOpen} title={vault.readOnly ? t.readOnlyClear : t.readOnlySet} action="?/readOnly"
		fields={{ read_only: vault.readOnly ? 'false' : 'true' }} confirmLabel={vault.readOnly ? t.readOnlyClear : t.readOnlySet}>
		<p>{vault.readOnly ? t.readOnlyClearBody : t.readOnlySetBody}</p>
	</ConfirmDialog>

	{#if joinable}
		<ConfirmDialog bind:open={joinOpen} title={fmt(t.selfAddTitle, { slug: vault.slug })} action="?/selfAdd" confirmLabel={t.selfAdd} danger>
			<div class="field">
				<label for="sa-role">{t.role}</label>
				<select id="sa-role" name="role_id" required>
					{#each roles as r (r.id)}<option value={r.id}>{r.name}</option>{/each}
				</select>
			</div>
			<p>{t.selfAddBody}</p>
		</ConfirmDialog>
	{/if}
{/if}

<style>
	.tools {
		gap: 0.5rem;
		margin-bottom: 0.6rem;
	}
	.pad {
		padding: 1rem;
	}
	fieldset {
		border: 0;
		padding: 0;
		margin: 0 0 0.75rem;
	}
</style>
