<script lang="ts">
	// A form that lives on the page (not in a dialog) and whose action is `privileged`: on 428 it asks the password in
	// place and sends the same fields again, so nothing typed is lost. Password fields are emptied after a save and
	// never held in component state by this form.
	import { tick, type Snippet } from 'svelte';
	import { enhance } from '$app/forms';
	import { withToast } from '../enhance.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import KeyConfirm from './KeyConfirm.svelte';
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
		/** Asked before anything goes, once for each `subject`: the server does not always ask for a password. */
		confirm?: { action: string; subject: string } | null;
		/** Not the page's main button: another form of it has that. */
		quiet?: boolean;
		/** The field a refusal is about (its `name`); the form marks it and moves the focus there. */
		invalidField?: string | null;
		onsuccess?: (data: Record<string, unknown> | undefined) => void;
	};
	let { action, submitLabel, label, children, ready = true, danger = false, confirm = null, quiet = false, invalidField = $bindable(null), onsuccess }: Props = $props();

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
	let asking = $state(false);
	/** What the person said yes to; another choice asks again. */
	let agreed: string | null = null;

	const withToastSubmit = withToast({
		pending: (on) => {
			pending = on;
			if (on && stepUp) secret()?.focus();
		},
		reset: false,
		// The message is beside the button. A refusal about a field may be off screen there, so it is a toast as well,
		// and so is one that comes after the form was closed.
		inline: (data) => !!form && typeof data?.field !== 'string',
		success: (data) => void saved(data),
		failure: (message, data) => void refused(message, data)
	});

	const inputOf = (name: string) => form?.querySelector<HTMLElement>(`[name="${name}"]`);
	/** Where what is typed belongs once the password was asked for: never the button, from which letters reach the page's keys. */
	const secret = () => inputOf(needsCode && password ? 'stepup_code' : 'stepup_password');

	const emptySecrets = () => form?.querySelectorAll<HTMLInputElement>('input[type="password"]').forEach((el) => (el.value = ''));

	async function saved(data: Record<string, unknown> | undefined) {
		error = '';
		agreed = null;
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
		if (data?.stepUp !== true) agreed = null;
		// The password was right, and a code works once: the next try goes without them.
		if (data?.passed === true) {
			stepUp = needsCode = false;
			password = code = '';
		}
		reauth = data?.reauth === true || data?.sessionRequired === true;
		invalidField = typeof data?.field === 'string' ? data.field : null;
		if (data?.stepUp === true) {
			stepUp = true;
			if (data.stepUpCode === true) needsCode = true;
			else password = '';
			code = '';
			await tick();
			secret()?.focus();
		} else if (invalidField) {
			await tick();
			const el = inputOf(invalidField);
			el?.closest('details')?.setAttribute('open', '');
			el?.focus();
		} else {
			// The password field may be gone by now; the message is beside the button.
			await tick();
			(stepUp ? secret() : submit)?.focus();
		}
	}
	/** Enter held down is one press: it never sends, nor sends again. */
	function onkeydown(e: KeyboardEvent) {
		if (e.key === 'Enter' && e.repeat && !(e.target instanceof HTMLTextAreaElement)) e.preventDefault();
		// While it waits, a letter on the button may be the start of the password: it runs nothing.
		if (pending && e.target === submit && (e.key.length === 1 || e.key === 'Dead') && !e.ctrlKey && !e.metaKey) e.preventDefault();
	}
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<form
	bind:this={form}
	method="POST"
	{action}
	aria-label={label}
	{onkeydown}
	use:enhance={(input) => {
		// Signing in again sends no change: nothing to ask or to wait for. Any other button of the form is asked about.
		if (input.submitter?.getAttribute('formaction') === '/sair') return withToastSubmit(input);
		// `disabled` on the focused button would drop the focus on the page body, so a second press is refused here.
		if (pending || !ready) return input.cancel();
		if (confirm && agreed !== confirm.subject) {
			asking = true;
			return input.cancel();
		}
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
{#if confirm}
	<KeyConfirm bind:open={asking} action={confirm.action} subject={confirm.subject} danger
		onconfirm={() => { agreed = confirm.subject; form?.requestSubmit(); }} />
{/if}

<style>
	.error {
		color: var(--color-error);
	}
</style>
