<script lang="ts">
	import { i18n } from '#lib/i18n/use.ts';
	import { fmt } from '#lib/i18n/format.ts';
	import { confirmed } from '../rules.ts';

	// The inline confirm of the keyboard layer: a focus-trapped modal (native <dialog>). `y` confirms, `n` and Esc cancel.
	// `Enter` confirms only a plain prompt; a dangerous one (or one that needs the typed name) never confirms on a bare key:
	// it opens with the focus on Cancel, and with `requireText` the button stays off until the exact text is typed.
	type Props = {
		open?: boolean;
		action: string;
		subject?: string;
		danger?: boolean;
		requireText?: string;
		onconfirm: () => void;
		oncancel?: () => void;
	};
	let { open = $bindable(false), action, subject = '', danger = false, requireText, onconfirm, oncancel }: Props = $props();

	const t = $derived(i18n().t.keys.confirm);
	const uid = $props.id();
	let dialog: HTMLDialogElement | undefined = $state();
	let typed = $state('');
	const ok = $derived(!requireText || confirmed(typed, requireText));
	let done = false;

	$effect(() => {
		if (!dialog) return;
		if (open && !dialog.open) {
			typed = '';
			done = false;
			dialog.showModal();
			const first = danger || requireText ? '[data-cancel]' : '[data-ok]';
			if (requireText) dialog.querySelector<HTMLInputElement>('input')?.focus();
			else dialog.querySelector<HTMLElement>(first)?.focus();
		} else if (!open && dialog.open) {
			dialog.close();
		}
	});

	function go() {
		if (!ok || done) return;
		done = true;
		open = false;
		onconfirm();
	}
	function cancel() {
		if (done) return;
		done = true;
		open = false;
		oncancel?.();
	}
	function onkeydown(e: KeyboardEvent) {
		if (e.ctrlKey || e.metaKey || e.altKey) return;
		const inField = (e.target as HTMLElement | null)?.tagName === 'INPUT';
		if (inField) return;
		if (e.key === 'y' && !requireText) {
			e.preventDefault();
			go();
		} else if (e.key === 'n') {
			e.preventDefault();
			cancel();
		}
	}
</script>

<dialog
	bind:this={dialog}
	class="keyconfirm"
	class:danger
	role={danger ? 'alertdialog' : 'dialog'}
	aria-labelledby="{uid}-t"
	aria-describedby="{uid}-d"
	{onkeydown}
	onclose={cancel}
>
	<form
		onsubmit={(e) => {
			e.preventDefault();
			go();
		}}
	>
		<h2 id="{uid}-t">{fmt(t.title, { action })}</h2>
		<p id="{uid}-d" class="subject">{subject ? fmt(t.subject, { subject }) : ''}</p>
		{#if requireText}
			<div class="field">
				<label for="{uid}-i">{t.typed} <strong>{requireText}</strong></label>
				<input id="{uid}-i" type="text" bind:value={typed} autocomplete="off" autocapitalize="off" spellcheck="false" />
			</div>
		{:else}
			<p class="keys" aria-hidden="true">{t.keys}</p>
		{/if}
		<div class="footer">
			<button type="button" class="btn ghost" data-cancel onclick={cancel}>{t.no}</button>
			<button type="submit" class="btn {danger ? 'danger solid' : 'primary'}" data-ok disabled={!ok}>{t.yes}</button>
		</div>
	</form>
</dialog>

<style>
	dialog {
		width: min(26rem, calc(100vw - 2rem));
		padding: 1.2rem;
		border: 1px solid var(--color-border-strong);
		border-radius: var(--radius-lg);
		background: var(--color-surface);
		color: var(--color-text);
		box-shadow: var(--shadow-2);
	}
	dialog.danger {
		border-color: var(--color-error);
	}
	dialog::backdrop {
		background: rgb(0 0 0 / 0.5);
	}
	h2 {
		font-size: 1.05rem;
	}
	.subject {
		margin: 0.3rem 0 0.6rem;
		color: var(--color-text-2);
		overflow-wrap: anywhere;
	}
	.keys {
		margin: 0;
		font-family: var(--font-mono);
		font-size: 0.78rem;
		color: var(--color-text-dim);
	}
	.footer {
		display: flex;
		justify-content: flex-end;
		gap: 0.5rem;
		margin-top: 1rem;
	}
</style>
