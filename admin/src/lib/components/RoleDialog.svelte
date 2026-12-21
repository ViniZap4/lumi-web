<script lang="ts">
	// The one role control of the panel: the same list for a person, a group, the whole organization or oneself
	// (SPEC-ADMIN §2.11). ConfirmDialog around it carries the step-up retry.
	import { type Snippet, tick } from 'svelte';
	import type { VaultRole } from '../admin.ts';
	import { i18n } from '../i18n/use.ts';
	import { roleChoices } from '../members.ts';
	import ConfirmDialog from './ConfirmDialog.svelte';

	type Props = {
		open?: boolean;
		title: string;
		action: string;
		fields?: Record<string, string>;
		confirmLabel: string;
		/** null while they load, 'failed' when they could not be read. */
		roles: readonly VaultRole[] | null | 'failed';
		/** The role held today, never a choice by itself. */
		current?: string | null;
		/** A disabled account: only narrower roles. */
		disabled?: boolean;
		/** Gate of the caller's own fields. */
		ready?: boolean;
		/** What happens on confirm. */
		effects: readonly string[];
		danger?: boolean;
		children?: Snippet;
	};
	let { open = $bindable(false), title, action, fields = {}, confirmLabel, roles, current = null, disabled = false, ready = true, effects,
		danger = false, children }: Props = $props();

	const i = i18n();
	const t = $derived(i.t.members);
	let role = $state('');
	let box = $state<HTMLFieldSetElement>();
	const list = $derived(Array.isArray(roles) ? roleChoices(roles, current, disabled) : []);
	const chosen = $derived(list.find((r) => r.id === role));

	$effect.pre(() => {
		if (open) role = current ?? '';
	});
	// Start on the role held today (a dialog focuses its first radio, and one arrow would then skip past the current
	// one), also when the roles arrive after the dialog opened. With fields of its own the caller's first field wins.
	$effect(() => {
		if (!open || children || list.length === 0) return;
		void tick().then(() => (box?.querySelector<HTMLElement>('input:checked') ?? box?.querySelector<HTMLElement>('input'))?.focus());
	});
</script>

<ConfirmDialog bind:open {title} {action} {fields} {confirmLabel} {danger} live
	effects={[...(chosen?.sensitive && role !== current ? [{ warn: t.roles.sensitiveHint }] : []), ...effects]}
	ready={ready && chosen !== undefined && role !== current}>
	{@render children?.()}
	<fieldset class="roles" bind:this={box}>
		<legend class="label">{t.roles.legend}</legend>
		{#if roles === null}
			<p class="muted" role="status">{t.roles.loading}</p>
		{:else if roles === 'failed'}
			<p class="err" role="alert">{t.roles.failed}</p>
		{:else}
			{#each list as r (r.id)}
				<label class="role">
					<input type="radio" name="role_id" value={r.id} bind:group={role} />
					<span class="name">{r.name}</span>
					{#if r.level}<span class="muted">{t.levels[r.level]}</span>{/if}
					{#if !r.seed}<span class="tag">{t.roles.custom}</span>{/if}
					{#if r.sensitive}<span class="tag">{t.roles.sensitive}</span>{/if}
					{#if r.id === current}<span class="tag now">{t.roles.current}</span>{/if}
				</label>
			{/each}
			{#if disabled}<p class="hint">{t.roles.narrower}</p>{/if}
		{/if}
	</fieldset>
</ConfirmDialog>

<style>
	.roles {
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
		border: 0;
		padding: 0;
		margin: 0 0 0.75rem;
		max-height: 40vh;
		overflow-y: auto;
	}
	.role {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.2rem 0.55rem;
		padding: 0.35rem 0.5rem;
		border-radius: var(--radius);
		cursor: pointer;
	}
	.role:has(input:checked) {
		background: var(--color-selected-bg);
	}
	.role input {
		width: auto;
		margin: 0;
	}
	.name {
		font-weight: 600;
	}
	.tag {
		font-size: 0.75rem;
		color: var(--color-secondary);
	}
	.tag.now {
		margin-left: auto;
		color: var(--color-text-dim);
	}
	.err {
		color: var(--color-error);
	}
</style>
