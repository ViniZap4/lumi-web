<script lang="ts">
	// A form that lives on the page (not in a dialog) and whose action is `privileged`: on 428 it asks the password in
	// place and sends the same fields again, so nothing typed is lost. Password fields are emptied after a save and
	// never held in component state by this form.
	import { tick, type Snippet } from 'svelte';
	import { enhance } from '$app/forms';
	import { withToast } from '../enhance.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import StepUpFields from './StepUpFields.svelte';

	type Props = {
		action: string;
		submitLabel: string;
		label: string;
		children: Snippet;
		/** Nothing to send yet, e.g. the choice is the current one. */
		ready?: boolean;
		/** It exposes or takes away. */
		danger?: boolean;
		/** Not the page's main button: another form of it has that. */
		quiet?: boolean;
		/** The field a refusal is about (its `name`); the form marks it and moves the focus there. */
		invalidField?: string | null;
		onsuccess?: (data: Record<string, unknown> | undefined) => void;
	};
	let { action, submitLabel, label, children, ready = true, danger = false, quiet = false, invalidField = $bindable(null), onsuccess }: Props = $props();

	const i = i18n();
	const uid = $props.id();
	let form: HTMLFormElement | undefined = $state();
	let submit: HTMLButtonElement | undefined = $state();
	let pending = $state(false);
	let error = $state('');
	let stepUp = $state(false);
	let needsCode = $state(false);
	let password = $state('');
	let code = $state('');
	let reauth = $state(false);

	const withToastSubmit = withToast({
		pending: (on) => (pending = on),
		reset: false,
		// The message is beside the button. A refusal about a field may be off screen there, so it is a toast as well.
		inline: (data) => typeof data?.field !== 'string',
		success: (data) => void saved(data),
		failure: (message, data) => void refused(message, data)
	});

	const inputOf = (name: string) => form?.querySelector<HTMLElement>(`[name="${name}"]`);

	const emptySecrets = () => form?.querySelectorAll<HTMLInputElement>('input[type="password"]').forEach((el) => (el.value = ''));

	async function saved(data: Record<string, unknown> | undefined) {
		error = '';
		stepUp = needsCode = reauth = false;
		password = code = '';
		invalidField = null;
		emptySecrets();
		// The password field that had the focus is gone: keep the person in the form.
		submit?.focus();
		onsuccess?.(data);
	}

	async function refused(message: string, data: Record<string, unknown> | undefined) {
		error = message;
		reauth = data?.reauth === true || data?.sessionRequired === true;
		invalidField = typeof data?.field === 'string' ? data.field : null;
		if (data?.stepUp === true) {
			stepUp = true;
			if (data.stepUpCode === true) needsCode = true;
			else password = '';
			code = '';
			await tick();
			inputOf(needsCode && password ? 'stepup_code' : 'stepup_password')?.focus();
		} else if (invalidField) {
			await tick();
			const el = inputOf(invalidField);
			el?.closest('details')?.setAttribute('open', '');
			el?.focus();
		} else submit?.focus();
	}
</script>

<form
	bind:this={form}
	method="POST"
	{action}
	aria-label={label}
	use:enhance={(input) => {
		// `disabled` on the focused button would drop the focus on the page body, so a second press is refused here.
		if (pending || !ready) return input.cancel();
		return withToastSubmit(input);
	}}
>
	{@render children()}
	{#if stepUp}<StepUpFields bind:password bind:code {needsCode} />{/if}
	{#if error}<p class="error" role="alert" id="{uid}-error">{error}</p>{/if}
	<div class="row">
		<button bind:this={submit} class="btn {danger ? 'danger solid' : quiet ? '' : 'primary'}" type="submit" disabled={!ready} aria-disabled={pending} aria-busy={pending}>
			{pending ? i.t.common.action.pending : submitLabel}
		</button>
		{#if reauth}<button type="submit" class="btn" formaction="/sair" formnovalidate onclick={emptySecrets}>{i.t.components.confirm.reauth}</button>{/if}
	</div>
</form>

<style>
	.error {
		color: var(--color-error);
	}
</style>
