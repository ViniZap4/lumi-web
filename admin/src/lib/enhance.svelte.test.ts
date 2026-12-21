// A saved form never drops the keyboard focus on the page body (Kit does, on every successful action).
import { afterEach, describe, expect, it } from 'vitest';
import { withToast } from './enhance.ts';
import { toasts } from './toast.svelte.ts';

afterEach(() => (document.body.innerHTML = ''));

async function succeed(during: () => void) {
	const done = await withToast()({} as never);
	await done!({ result: { type: 'success', status: 200, data: { ok: true, message: 'ok' } }, update: async () => during() } as never);
}
describe('focus after a save', () => {
	it('returns to where it was', async () => {
		document.body.innerHTML = '<main id="conteudo" tabindex="-1"><button id="b">Mudar</button></main>';
		const b = document.getElementById('b')!;
		b.focus();
		await succeed(() => b.blur());
		expect(document.activeElement).toBe(b);
	});
	it('goes to the page content when the control is gone, and never steals a new focus', async () => {
		document.body.innerHTML = '<main id="conteudo" tabindex="-1"><button id="b">Tirar</button><input id="i"></main>';
		const b = document.getElementById('b')!;
		b.focus();
		await succeed(() => b.remove());
		expect(document.activeElement).toBe(document.getElementById('conteudo'));
		await succeed(() => document.getElementById('i')!.focus());
		expect(document.activeElement).toBe(document.getElementById('i'));
	});
});

it('refusals of one form replace each other, and one shown in place is not a toast', async () => {
	toasts.list = [];
	const submit = withToast({ inline: (d) => d?.stepUp === true });
	const refuse = async (data: Record<string, unknown>) =>
		(await submit({} as never))!({ result: { type: 'failure', status: 400, data }, update: async () => {} } as never);
	await refuse({ message: 'um' });
	await refuse({ message: 'dois' });
	expect(toasts.list.map((t) => t.message)).toEqual(['dois']);
	await refuse({ message: 'senha', stepUp: true });
	expect(toasts.list).toEqual([]);
});
