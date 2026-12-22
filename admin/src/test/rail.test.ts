// The choice of an open or compact menu: a cookie, set by a form that also works without JavaScript.
import { expect, it } from 'vitest';
import { actions } from '../routes/trilho/+page.server.ts';
import { actionEvent, outcome } from './event.ts';

const post = async (form: Record<string, string>) => {
	const ev = actionEvent({ path: '/trilho', form });
	const r = await outcome(() => (actions.default as (e: never) => unknown)(ev as never));
	return { jar: ev.cookies.jar, to: r.redirect?.location };
};

it('remembers a known state, out of reach of scripts, and goes back to the page', async () => {
	const { jar, to } = await post({ trilho: 'compact', voltar: '/usuarios' });
	expect(jar.get('lumi_admin_rail')).toMatchObject({ value: 'compact', options: { httpOnly: true, sameSite: 'strict', secure: true, path: '/' } });
	expect(to).toBe('/usuarios');
});
it('stores nothing else, and never leaves the panel', async () => {
	const { jar, to } = await post({ trilho: '"><script>', voltar: '//evil.example' });
	expect(jar.size).toBe(0);
	expect(to).toBe('/');
});
