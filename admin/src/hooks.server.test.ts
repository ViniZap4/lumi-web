import { describe, expect, it } from 'vitest';
import type { RequestEvent } from '@sveltejs/kit';
import { handle } from './hooks.server.ts';
import { isPublic } from '#lib/server/guard.ts';
import { sessions } from '#lib/server/sessions.ts';

function event(url: string, cookie?: string, theme?: string, rail?: string): RequestEvent {
	return {
		url: new URL(url),
		cookies: { get: (name: string) => (name === 'lumi_admin' ? cookie : name === 'lumi_admin_theme' ? theme : name === 'lumi_admin_rail' ? rail : undefined) },
		locals: {}
	} as unknown as RequestEvent;
}

describe('auth guard', () => {
	it('lets only the login, the healthcheck and static build files through without a session', () => {
		for (const p of ['/entrar', '/entrar/__data.json', '/healthz', '/_app/immutable/a.js', '/_app/version.json']) {
			expect(isPublic(p), p).toBe(true);
		}
		for (const p of ['/', '/usuarios', '/tokens', '/_app/remote/x', '/_app/env.js', '/entrar/x', '/sair']) {
			expect(isPublic(p), p).toBe(false);
		}
	});

	it('redirects to the login with no-store and the security headers', async () => {
		let resolved = false;
		const resolve = async () => {
			resolved = true;
			return new Response('page');
		};
		for (const [cookie, location] of [
			[undefined, '/entrar'],
			['stale', '/entrar?motivo=sessao']
		] as const) {
			const res = await handle({ event: event('http://localhost/usuarios', cookie), resolve });
			expect(res.status).toBe(303);
			expect(res.headers.get('Location')).toBe(location);
			expect(res.headers.get('Cache-Control')).toBe('no-store');
			expect(res.headers.get('X-Frame-Options')).toBe('DENY');
		}
		expect(resolved).toBe(false);
	});

	it('serves a page with a live session, and the healthcheck without one', async () => {
		const s = sessions.create('lpa_x', { id: 't', name: 'painel', expiresAt: Number.MAX_SAFE_INTEGER });
		const resolve = async () => new Response('page');
		const ev = event('http://localhost/usuarios', s.id);
		const res = await handle({ event: ev, resolve });
		expect(await res.text()).toBe('page');
		expect(ev.locals.session?.id).toBe(s.id);
		expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
		const health = await handle({ event: event('http://localhost/healthz'), resolve });
		expect(health.status).toBe(200);
		sessions.delete(s.id);
	});

	it('puts only a known theme on <html>, from the cookie', async () => {
		const s = sessions.create('lpa_x', { id: 't', name: 'painel', expiresAt: Number.MAX_SAFE_INTEGER });
		const html = '<html data-theme="%lumi.theme%">';
		const resolve = async (_e: unknown, opts?: { transformPageChunk?: (i: { html: string; done: boolean }) => string }) =>
			new Response(opts?.transformPageChunk?.({ html, done: true }) ?? html);
		for (const [cookie, want] of [['light', 'light'], ['dracula', 'dracula'], ['"><script>', 'auto'], [undefined, 'auto']] as const) {
			const res = await handle({ event: event('http://localhost/', s.id, cookie), resolve: resolve as never });
			expect(await res.text()).toBe(`<html data-theme="${want}">`);
		}
		sessions.delete(s.id);
	});

	it('puts the state of the menu on <html>, so nothing moves while the page loads; only a known one', async () => {
		const s = sessions.create('lpa_x', { id: 't', name: 'painel', expiresAt: Number.MAX_SAFE_INTEGER });
		const html = '<html data-rail="%lumi.rail%">';
		const resolve = async (_e: unknown, opts?: { transformPageChunk?: (i: { html: string; done: boolean }) => string }) => new Response(opts?.transformPageChunk?.({ html, done: true }) ?? html);
		for (const [cookie, want] of [['open', 'open'], ['compact', 'compact'], ['"><script>', 'auto'], [undefined, 'auto']] as const) {
			const res = await handle({ event: event('http://localhost/', s.id, undefined, cookie), resolve: resolve as never });
			expect(await res.text()).toBe(`<html data-rail="${want}">`);
		}
		sessions.delete(s.id);
	});

	it('resolves the language per request (cookie, then Accept-Language) and puts it on <html lang>', async () => {
		const s = sessions.create('lpa_x', { id: 't', name: 'painel', expiresAt: Number.MAX_SAFE_INTEGER });
		const html = '<html lang="%lumi.lang%">';
		const resolve = async (_e: unknown, opts?: { transformPageChunk?: (i: { html: string; done: boolean }) => string }) =>
			new Response(opts?.transformPageChunk?.({ html, done: true }) ?? html);
		const withLang = (lang: string | undefined, accept: string | undefined) =>
			({
				url: new URL('http://localhost/'),
				cookies: { get: (n: string) => (n === 'lumi_admin' ? s.id : n === 'lumi_admin_lang' ? lang : undefined) },
				request: new Request('http://localhost/', { headers: accept ? { 'accept-language': accept } : {} }),
				locals: {}
			}) as unknown as RequestEvent;
		for (const [lang, accept, want] of [
			[undefined, 'en-US,en;q=0.9', 'en'],
			[undefined, 'pt-BR,pt;q=0.9', 'pt-BR'],
			['pt-BR', 'en-US', 'pt-BR'],
			['en', 'pt-BR', 'en'],
			['"><script>', undefined, 'pt-BR']
		] as const) {
			const ev = withLang(lang, accept);
			const res = await handle({ event: ev, resolve: resolve as never });
			expect(await res.text()).toBe(`<html lang="${want}">`);
			expect(ev.locals.locale).toBe(want);
		}
		sessions.delete(s.id);
	});

	it('answers a foreign Origin in the request language, with no cookie checks skipped', async () => {
		const post = (accept: string) =>
			({
				url: new URL('http://localhost/usuarios'),
				cookies: { get: () => undefined },
				request: new Request('http://localhost/usuarios', { method: 'POST', headers: { origin: 'http://evil.example', 'accept-language': accept } }),
				locals: {}
			}) as unknown as RequestEvent;
		const resolve = async () => new Response('page');
		const en = await handle({ event: post('en'), resolve });
		expect(en.status).toBe(403);
		expect(await en.text()).toBe('Origin not allowed.\n');
		const pt = await handle({ event: post('pt-BR'), resolve });
		expect(await pt.text()).toBe('Origem não permitida.\n');
	});

	it('guards the enterprise pages like every other (SPEC-ENTERPRISE §15.3): session, Origin on POST', async () => {
		const pages = ['/organizacao', '/grupos', '/grupos/22222222-3333-4444-8555-666666666666', '/acesso', '/acesso/exportar', '/provedores', '/politicas'];
		const resolve = async () => new Response('page');
		for (const p of pages) {
			expect(isPublic(p), p).toBe(false);
			const res = await handle({ event: event(`http://localhost${p}`), resolve });
			expect(res.status, p).toBe(303);
			const s = sessions.create('lpa_x', { id: 't', name: 'painel', expiresAt: Number.MAX_SAFE_INTEGER });
			const post = {
				url: new URL(`http://localhost${p}?/create`),
				cookies: { get: (n: string) => (n === 'lumi_admin' ? s.id : undefined) },
				request: new Request(`http://localhost${p}?/create`, { method: 'POST', headers: { origin: 'http://evil.example' } }),
				locals: {}
			} as unknown as RequestEvent;
			const refused = await handle({ event: post, resolve });
			expect(refused.status, p).toBe(403);
			sessions.delete(s.id);
		}
	});
});
