<script lang="ts">
	import type { Snippet } from 'svelte';
	import { enhance } from '$app/forms';
	import { withToast } from '../enhance.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import { confirmed } from '../rules.ts';
	import StepUpFields from './StepUpFields.svelte';

	type Props = {
		open?: boolean;
		title: string;
		action: string;
		fields?: Record<string, string>;
		confirmLabel: string;
		danger?: boolean;
		/** Destructive actions ask to type this first; the server action checks it again. */
		requireText?: string;
		requireLabel?: string;
		/** Extra gate from the caller, e.g. an acknowledgement checkbox inside `children`. */
		ready?: boolean;
		/** What happens on confirm, one line each: `warn` for the one that exposes or takes away. */
		effects?: readonly (string | { readonly warn: string })[];
		children?: Snippet;
		onfailure?: (message: string, data: Record<string, unknown> | undefined) => void;
		onsuccess?: (data: Record<string, unknown> | undefined) => void;
		/** No success toast: the caller shows the result itself. */
		quiet?: boolean;
		/** The effects change with a choice in `children`: announce them. */
		live?: boolean;
	};

	let {
		open = $bindable(false),
		title,
		action,
		fields = {},
		confirmLabel,
		danger = false,
		requireText,
		requireLabel,
		ready = true,
		effects = [],
		children,
		onfailure,
		onsuccess,
		quiet = false,
		live = false
	}: Props = $props();

	const i = i18n();
	const uid = $props.id();
	let dialog: HTMLDialogElement | undefined = $state();
	let typed = $state('');
	let pending = $state(false);
	let error = $state('');
	/** The API answered 428: the same form goes again with the person's password (SPEC-ENTERPRISE §13.4). */
	let stepUp = $state(false);
	let password = $state('');
	/** The step-up answered mfa_required: the person's second-factor code goes too. */
	let needsCode = $state(false);
	let code = $state('');
	/** 403 reauth_required: only a fresh sign-in clears it, so the dialog offers one (admin-v1.yaml, conventions). */
	let reauth = $state(false);
	const matches = $derived(!requireText || confirmed(typed, requireText));

	let form: HTMLFormElement | undefined = $state();

	/** Keyboard layer: `y` confirms and `n` cancels from the buttons, but never when a typed name is required. */
	function onkeydown(e: KeyboardEvent) {
		if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
		const target = e.target as HTMLElement | null;
		if (target && target !== dialog && target.tagName !== 'BUTTON') return;
		if (e.key === 'n') {
			e.preventDefault();
			open = false;
		} else if (e.key === 'y' && !requireText && ready && !pending) {
			e.preventDefault();
			form?.requestSubmit();
		}
	}

	$effect(() => {
		if (!dialog) return;
		if (open && !dialog.open) {
			typed = '';
			error = '';
			stepUp = false;
			password = '';
			needsCode = false;
			code = '';
			reauth = false;
			dialog.showModal();
		} else if (!open) {
			// A closed dialog keeps no password in the page.
			password = code = '';
			if (dialog.open) dialog.close();
		}
	});
</script>

<dialog
	bind:this={dialog}
	class="confirm"
	class:danger
	aria-labelledby="{uid}-title"
	aria-describedby="{uid}-body"
	role={danger ? 'alertdialog' : 'dialog'}
	onclose={() => (open = false)}
	{onkeydown}
>
	<form
		bind:this={form}
		method="POST"
		{action}
		use:enhance={withToast({
			pending: (on) => (pending = on),
			quiet,
			success: (data) => {
				open = false;
				onsuccess?.(data);
			},
			failure: (message, data) => {
				error = message;
				// A token cannot do what needs a person: the way out is the same, sign in again as one.
				reauth = data?.reauth === true || data?.sessionRequired === true;
				if (data?.stepUp === true) {
					stepUp = true;
					const wantsCode = data.stepUpCode === true;
					if (wantsCode) needsCode = true;
					else password = '';
					code = '';
					const focus = wantsCode ? 'stepup_code' : 'stepup_password';
					queueMicrotask(() => dialog?.querySelector<HTMLInputElement>(`input[name="${focus}"]`)?.focus());
				}
				onfailure?.(message, data);
			}
		})}
	>
		<h2 id="{uid}-title">{title}</h2>
		<div id="{uid}-body" class="body">
			{#each Object.entries(fields) as [name, value] (name)}
				<input type="hidden" {name} {value} />
			{/each}
			{@render children?.()}
			{#if effects.length}
				<!-- The live region is around the list, and the list says it is one: without bullets some browsers forget. -->
				<div role={live ? 'status' : undefined}>
					<!-- svelte-ignore a11y_no_redundant_roles -->
					<ul class="effects" role="list">
						{#each effects as e (typeof e === 'string' ? e : e.warn)}<li class:warn={typeof e !== 'string'}>{typeof e === 'string' ? e : e.warn}</li>{/each}
					</ul>
				</div>
			{/if}
			{#if requireText}
				<div class="field">
					<label for="{uid}-confirm">
						{requireLabel ?? i.t.components.confirm.typeToConfirm} <strong class="target">{requireText}</strong>
					</label>
					<input
						id="{uid}-confirm"
						type="text"
						name="confirm"
						bind:value={typed}
						autocomplete="off"
						autocapitalize="off"
						spellcheck="false"
						required
					/>
				</div>
			{/if}
			{#if stepUp}
				<StepUpFields bind:password bind:code {needsCode} />
			{/if}
			{#if error}
				<p class="error" role="alert">{error}</p>
			{/if}
			{#if reauth}
				<button type="submit" class="btn small" formaction="/sair" formnovalidate>{i.t.components.confirm.reauth}</button>
			{/if}
		</div>
		<div class="footer">
			<button type="button" class="btn ghost" onclick={() => (open = false)}>{i.t.common.action.cancel}</button>
			<button
				type="submit"
				class="btn {danger ? 'danger solid' : 'primary'}"
				disabled={!matches || !ready || pending || (stepUp && !password) || (needsCode && !code)}
				aria-busy={pending}
			>
				{pending ? i.t.common.action.pending : confirmLabel}
			</button>
		</div>
	</form>
</dialog>

<style>
	dialog {
		width: min(34rem, calc(100vw - 2rem));
		padding: 1.4rem;
		border: 1px solid var(--color-border-strong);
		border-radius: var(--radius-lg);
		background: var(--color-surface);
		color: var(--color-text);
		box-shadow: var(--shadow-2);
	}
	dialog[open] {
		animation: pop 160ms ease-out;
	}
	@keyframes pop {
		from {
			opacity: 0;
			transform: translateY(6px) scale(0.98);
		}
	}
	h2 {
		font-size: 1.1rem;
	}
	dialog.danger {
		border-color: var(--color-error);
	}
	dialog::backdrop {
		background: rgb(0 0 0 / 0.55);
		backdrop-filter: blur(2px);
	}
	.body {
		color: var(--color-text);
	}
	.effects {
		margin: 0 0 0.9rem;
		padding: 0 0 0 0.9rem;
		border-left: 2px solid var(--color-border-strong);
		list-style: none;
	}
	.effects li {
		padding: 2px 0;
	}
	.effects .warn {
		color: var(--color-warning);
	}
	.target {
		color: var(--color-text);
		user-select: all;
	}
	.error {
		color: var(--color-error);
	}
	.footer {
		display: flex;
		justify-content: flex-end;
		gap: 0.5rem;
		margin-top: 1rem;
	}
</style>
