<script lang="ts">
	// The trust settings shared by "Aprovar servidor" and "Alterar" (SPEC-ENTERPRISE §14.2): level, capability ceiling,
	// allowed subjects, expiry and the other side's organization name. Rendered inside a ConfirmDialog form; the server
	// action reads the same field names and checks them again.
	import { CAPABILITIES, TRUST_LEVELS, expiryDay, type Trust, type TrustLevel } from '../trust.ts';
	import { fmt } from '../i18n/format.ts';
	import { i18n } from '../i18n/use.ts';

	type Props = {
		/** The trust being changed; null for a new approval. */
		trust: Trust | null;
		/** The peer's address, for the subject pattern hint ("name@peer"). */
		peer: string;
		/** Prefix for element ids, unique per dialog. */
		uid: string;
	};
	let { trust, peer, uid }: Props = $props();

	const i = i18n();
	const t = $derived(i.t.trust);
	const today = new Date().toISOString().slice(0, 10);

	// svelte-ignore state_referenced_locally
	let level = $state<TrustLevel>(trust?.level ?? 'link');
	// svelte-ignore state_referenced_locally
	let ceilingMode = $state<'none' | 'set'>(trust?.ceiling ? 'set' : 'none');
	// svelte-ignore state_referenced_locally
	let picked = $state<string[]>(trust?.ceiling ? [...trust.ceiling] : ['note.read']);
	/** Patterns already on the trust (`*`, `note.*`) keep a checkbox of their own, so a change never drops them. */
	const extra = $derived((trust?.ceiling ?? []).filter((c) => !(CAPABILITIES as readonly string[]).includes(c)));
	const peerHost = $derived(peer || t.cols.server.toLowerCase());
</script>

<fieldset class="group">
	<legend class="label">{t.form.level}</legend>
	{#each TRUST_LEVELS as l (l)}
		<label class="check">
			<input type="radio" name="trust_level" value={l} bind:group={level} />
			<span><strong>{t.levels[l]}</strong> <small class="muted">{t.levelHints[l]}</small></span>
		</label>
	{/each}
</fieldset>

<fieldset class="group">
	<legend class="label">{t.form.ceiling}</legend>
	<label class="check"><input type="radio" name="ceiling_mode" value="none" bind:group={ceilingMode} /> {t.form.ceilingNone}</label>
	<label class="check"><input type="radio" name="ceiling_mode" value="set" bind:group={ceilingMode} /> {t.form.ceilingSet}</label>
	{#if ceilingMode === 'set'}
		<div class="caps">
			{#each [...CAPABILITIES, ...extra] as c (c)}
				<label class="check mono"><input type="checkbox" name="ceiling" value={c} bind:group={picked} /> {c}</label>
			{/each}
		</div>
	{/if}
</fieldset>

<div class="field">
	<label for="{uid}-subjects">{t.form.subjects}</label>
	<textarea id="{uid}-subjects" name="allowed_subjects" rows="3" class="mono" autocomplete="off" autocapitalize="off" spellcheck="false"
		>{trust?.allowedSubjects?.join('\n') ?? ''}</textarea>
	<small class="muted">{fmt(t.form.subjectsHint, { peer: peerHost })}</small>
</div>

<div class="field">
	<label for="{uid}-expires">{t.form.expires}</label>
	<input id="{uid}-expires" type="date" name="expires" min={today} value={expiryDay(trust?.expiresAt ?? null)} />
	<small class="muted">{t.form.expiresHint}</small>
</div>

<div class="field">
	<label for="{uid}-org">{t.form.orgName}</label>
	<input id="{uid}-org" name="org_name" maxlength="200" autocomplete="off" value={trust?.orgName ?? ''} />
</div>

<style>
	.group {
		display: flex;
		flex-direction: column;
		gap: 0.3rem;
		border: 0;
		padding: 0;
		margin: 0 0 0.85rem;
	}
	.caps {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(10rem, 1fr));
		gap: 0.2rem 0.75rem;
		padding-left: 1.5rem;
	}
	.caps .check {
		font-size: 0.82rem;
	}
</style>
