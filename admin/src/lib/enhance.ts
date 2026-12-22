import { tick } from 'svelte';
import type { SubmitFunction } from '$app/forms';
import { i18n } from './i18n/use.ts';
import { dismiss, toast } from './toast.svelte.ts';

type Result = { ok?: boolean; message?: string } | undefined;

interface Options {
	success?: (data: Record<string, unknown> | undefined) => void;
	failure?: (message: string, data: Record<string, unknown> | undefined) => void;
	pending?: (on: boolean) => void;
	reset?: boolean;
	/** Skip the toast on success (the caller shows the result itself). */
	quiet?: boolean;
	/** Skip the toast of a refusal that the caller shows right where the person is looking. */
	inline?: (data: Record<string, unknown> | undefined) => boolean;
}

/**
 * Kit resets the focus to the page body after a successful action, which strands a keyboard user. The element that had
 * it (after a dialog closed: the button that opened it) gets it back; if it is gone, the page content does.
 */
async function keepingFocus(update: () => Promise<void>): Promise<void> {
	await tick();
	const had = document.activeElement;
	await update();
	await tick();
	if (document.activeElement && document.activeElement !== document.body) return;
	if (had instanceof HTMLElement && had !== document.body && had.isConnected) had.focus({ preventScroll: true });
	if (document.activeElement === document.body) document.getElementById('conteudo')?.focus({ preventScroll: true });
}

/**
 * `use:enhance` that toasts the action's message (already in the request's language) and reports a pending flag.
 * The answer stays on the page it was asked from: the address of an action (`?/name`) drops the page's own query, and Kit
 * would go there, losing the filter of the list and the focus of the password field. With the focus on the page body, the
 * password being typed would run the page's keys.
 */
export function withToast(options: Options = {}): SubmitFunction {
	const i = i18n();
	let last = 0;
	return () => {
		options.pending?.(true);
		// Trying again answers the last refusal: refusals of one form never pile up over it.
		dismiss(last);
		return async ({ result, update }) => {
			options.pending?.(false);
			if (result.type === 'success') {
				const data = result.data as Result & Record<string, unknown>;
				if (data?.message && !options.quiet) toast(data.message, 'ok');
				options.success?.(data);
				await keepingFocus(() => update({ reset: options.reset ?? true, navigate: false }));
			} else if (result.type === 'failure') {
				const data = result.data as Record<string, unknown> | undefined;
				const message = typeof data?.message === 'string' ? data.message : i.t.common.feedback.failed;
				if (!options.inline?.(data)) last = toast(message, 'alert');
				options.failure?.(message, data);
				await update({ reset: false, navigate: false });
			} else if (result.type === 'error') {
				const message = result.error?.message || i.t.common.feedback.panelError;
				last = toast(message, 'alert');
				options.failure?.(message, undefined);
			} else {
				// A redirect (e.g. to the login after a 401, or away from a deleted item).
				await update();
			}
		};
	};
}
