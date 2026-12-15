import { fail, redirect } from '@sveltejs/kit';
import { AdminError, adminErrorMessage } from '#lib/admin.ts';
import { fmt } from '#lib/i18n/format.ts';
import { addressOf, field } from '#lib/server/api.ts';
import { startMfaSession, startPasswordSession, startSession } from '#lib/server/auth.ts';
import { TOKEN_RE } from '#lib/server/guard.ts';
import { loginThrottle, mfaChallenges } from '#lib/server/sessions.ts';
import type { Actions, PageServerLoad } from './$types';

export type Tab = 'usuario' | 'token';

function tabOf(raw: string | null): Tab {
	return raw === 'token' ? 'token' : 'usuario';
}

export const load: PageServerLoad = ({ locals, url }) => {
	if (locals.session) redirect(303, '/');
	const reason = url.searchParams.get('motivo');
	const reasons: Record<string, string> = locals.t.login.reasons;
	return { reason: reason ? (reasons[reason] ?? null) : null, tab: tabOf(url.searchParams.get('aba')) };
};

/**
 * The registration rules of lumi-server (auth.CanonicaliseUsername: lower-case letters, digits, _ and -, no separator
 * at the ends, 3 to 32 bytes), so a typo never reaches the API.
 */
function canonicalUsername(raw: string): string | null {
	const u = raw.trim().toLowerCase();
	const bytes = new TextEncoder().encode(u).length;
	if (bytes < 3 || bytes > 32) return null;
	return /^[\p{Ll}\p{Nd}](?:[\p{Ll}\p{Nd}_-]*[\p{Ll}\p{Nd}])?$/u.test(u) ? u : null;
}

function wait(keys: string[]): number {
	return Math.max(0, ...keys.map((k) => loginThrottle.retryAfter(k)));
}

export const actions: Actions = {
	/** Username + password of a server admin (SPEC-PARTE2 §10): the API mints an lps_ session the panel keeps. */
	usuario: async (event) => {
		const ip = addressOf(event) ?? 'unknown';
		const t = event.locals.t;
		/** One generic answer for every refused password login: never whether the user exists, is locked or isn't admin. */
		const BAD_LOGIN = t.login.badLogin;
		const data = await event.request.formData();
		const typed = field(data, 'username');
		const password = field(data, 'password');
		const username = canonicalUsername(typed);
		const keys = username ? [ip, `user:${username}`] : [ip];
		const left = wait(keys);
		const keep = { tab: 'usuario' as const, username: typed.trim().slice(0, 64) };
		if (left > 0) return fail(429, { ...keep, message: fmt(t.login.tooMany, { s: left }) });
		// Same answer as a refusal from the API (and counted the same), so the form reveals nothing either.
		if (!username || password === '' || new TextEncoder().encode(password).length > 72) {
			loginThrottle.fail(ip);
			return fail(401, { ...keep, message: BAD_LOGIN });
		}
		try {
			await startPasswordSession(event, username, password, addressOf(event));
		} catch (error) {
			// Right password, second factor enrolled: ask for the code (SPEC-ENTERPRISE §13.3). Not a failure.
			if (error instanceof AdminError && error.details.code === 'mfa_required' && error.details.mfaToken) {
				const mfa = mfaChallenges.create(error.details.mfaToken, username);
				return fail(401, { ...keep, mfa, message: t.login.mfa.prompt });
			}
			if (error instanceof AdminError && error.kind === 'unauthorized') {
				for (const k of keys) loginThrottle.fail(k);
				return fail(401, { ...keep, message: BAD_LOGIN });
			}
			const status =
				error instanceof AdminError && error.kind === 'rateLimited'
					? 429
					: error instanceof AdminError && error.kind === 'accountLocked'
						? 423
						: 502;
			return fail(status, { ...keep, message: adminErrorMessage(error, {}, t) });
		}
		for (const k of keys) loginThrottle.succeed(k);
		redirect(303, '/');
	},

	/** The code of the second factor after a password that answered mfa_required. */
	mfa: async (event) => {
		const ip = addressOf(event) ?? 'unknown';
		const t = event.locals.t;
		const data = await event.request.formData();
		const id = field(data, 'mfa');
		const code = field(data, 'code').replace(/[\s-]/g, '').toLowerCase();
		const challenge = mfaChallenges.get(id);
		if (!challenge) return fail(401, { tab: 'usuario' as const, username: '', message: t.login.mfa.expired });
		const keep = { tab: 'usuario' as const, username: challenge.username, mfa: id };
		const keys = [ip, `user:${challenge.username}`];
		const left = wait(keys);
		if (left > 0) return fail(429, { ...keep, message: fmt(t.login.tooMany, { s: left }) });
		if (!/^[a-z0-9]{6,32}$/.test(code)) return fail(400, { ...keep, message: t.login.mfa.badCode });
		const method = /^\d{6}$/.test(code) ? ('totp' as const) : ('recovery' as const);
		try {
			await startMfaSession(event, challenge.mfaToken, method, code, addressOf(event));
		} catch (error) {
			if (error instanceof AdminError && error.kind === 'unauthorized') {
				for (const k of keys) loginThrottle.fail(k);
				if (error.details.code === 'invalid_code') return fail(401, { ...keep, message: t.login.mfa.badCode });
				mfaChallenges.delete(id);
				return fail(401, { tab: 'usuario' as const, username: challenge.username, message: t.login.mfa.expired });
			}
			const status =
				error instanceof AdminError && error.kind === 'rateLimited'
					? 429
					: error instanceof AdminError && error.kind === 'accountLocked'
						? 423
						: 502;
			return fail(status, { ...keep, message: adminErrorMessage(error, {}, t) });
		}
		mfaChallenges.delete(id);
		for (const k of keys) loginThrottle.succeed(k);
		redirect(303, '/');
	},

	/** An lpa_ token made in the terminal (`lumi-server token create`). */
	token: async (event) => {
		const ip = addressOf(event) ?? 'unknown';
		const t = event.locals.t;
		const keep = { tab: 'token' as const };
		const left = loginThrottle.retryAfter(ip);
		if (left > 0) return fail(429, { ...keep, message: fmt(t.login.tooMany, { s: left }) });
		const token = field(await event.request.formData(), 'token').trim();
		// A malformed token never reaches the API, so it costs nothing and isn't counted.
		if (!TOKEN_RE.test(token)) {
			return fail(400, { ...keep, message: t.login.notAToken });
		}
		try {
			await startSession(event, token, addressOf(event));
		} catch (error) {
			if (error instanceof AdminError && error.kind === 'unauthorized') {
				loginThrottle.fail(ip);
				return fail(401, { ...keep, message: t.login.badToken });
			}
			const status = error instanceof AdminError && error.kind === 'rateLimited' ? 429 : 502;
			return fail(status, { ...keep, message: adminErrorMessage(error, {}, t) });
		}
		loginThrottle.succeed(ip);
		redirect(303, '/');
	}
};
