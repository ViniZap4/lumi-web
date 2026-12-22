import { LUMI_ADMIN_API_URL } from '$app/env/private';
import { type ActionFailure, type Cookies, error as httpError, fail, redirect } from '@sveltejs/kit';
import { AdminClient, AdminError, type AdminErrorKind, adminErrorMessage } from '../admin.ts';
import { type PanelSession, cookieName, cookieOptions, sessions } from './sessions.ts';

/** The person's address goes along, so the API's audit and failure budget are theirs, not the panel's. */
export function clientFor(token: string, address?: string, signal?: AbortSignal): AdminClient {
	return new AdminClient(LUMI_ADMIN_API_URL, token, { forwardedFor: address, signal });
}

export interface Context {
	locals: App.Locals;
	cookies: Cookies;
	url: URL;
	getClientAddress: () => string;
}

export function addressOf(event: Pick<Context, 'getClientAddress'>): string | undefined {
	try {
		return event.getClientAddress();
	} catch {
		return undefined;
	}
}

function requireSession(event: Context): PanelSession {
	if (!event.locals.session) redirect(303, '/entrar?motivo=sessao');
	return event.locals.session;
}

/**
 * The token stopped working (revoked or expired): the panel session goes with it on the very first 401, so a dead
 * token is never retried.
 */
export function signOut(event: Context, session: PanelSession, reason = 'token'): never {
	sessions.delete(session.id);
	event.cookies.delete(cookieName(event.url), cookieOptions(event.url));
	event.locals.session = null;
	redirect(303, `/entrar?motivo=${reason}`);
}

/** Runs a read for a `load`; an API failure becomes the error page, a dead token a new login. `signal` ends its calls early. */
export async function read<T>(event: Context, run: (api: AdminClient) => Promise<T>, signal?: AbortSignal): Promise<T> {
	const session = requireSession(event);
	try {
		return await run(clientFor(session.token, addressOf(event), signal));
	} catch (error) {
		if (!(error instanceof AdminError)) throw error;
		if (error.kind === 'unauthorized') signOut(event, session);
		const status =
			error.kind === 'notFound' ? 404 : error.kind === 'invalid' ? 400 : error.kind === 'offline' ? 503 : 502;
		httpError(status, adminErrorMessage(error, {}, event.locals.t));
	}
}

/**
 * A secondary read (a dashboard panel, a detail page's side list): a failure shows as "unavailable" instead of
 * taking the whole page down. A dead token still signs out.
 */
export async function readOptional<T>(event: Context, run: (api: AdminClient) => Promise<T>, signal?: AbortSignal): Promise<T | null> {
	const session = requireSession(event);
	try {
		return await run(clientFor(session.token, addressOf(event), signal));
	} catch (error) {
		if (!(error instanceof AdminError)) throw error;
		if (error.kind === 'unauthorized') signOut(event, session);
		return null;
	}
}

export type Failure = { ok: false; message: string; [key: string]: unknown };
export type ActResult = { ok: true; message: string } | ActionFailure<Failure>;

/**
 * Runs a change for an action. Success and failure both carry a message in the request's language; failures keep the API's status,
 * so a form without JavaScript shows the error too.
 */
export async function act(
	event: Context,
	success: string,
	run: (api: AdminClient) => Promise<unknown>,
	overrides: Partial<Record<AdminErrorKind, string>> = {},
	onError?: (error: AdminError) => Promise<ActionFailure<Failure> | undefined> | ActionFailure<Failure> | undefined
): Promise<ActResult> {
	const session = requireSession(event);
	try {
		await run(clientFor(session.token, addressOf(event)));
		return { ok: true, message: success };
	} catch (error) {
		if (!(error instanceof AdminError)) throw error;
		if (error.kind === 'unauthorized') signOut(event, session);
		const custom = await onError?.(error);
		if (custom) return custom;
		// `act` never reads a step-up password, so a 428 here is a plain message: no dialog may ask and loop.
		if (error.kind === 'stepUp') {
			return fail(428, { ok: false, message: adminErrorMessage(error, overrides, event.locals.t) });
		}
		return failureOf(event, error, overrides);
	}
}

function failureOf(
	event: Context,
	error: AdminError,
	overrides: Partial<Record<AdminErrorKind, string>> = {}
): ActionFailure<Failure> {
	const status = error.status && error.status >= 400 && error.status < 600 ? error.status : 502;
	const message = adminErrorMessage(error, overrides, event.locals.t);
	// 428: the page reopens its confirm with a password field and sends the same form again (SPEC-ENTERPRISE §13.4).
	if (error.kind === 'stepUp') return fail(428, { ok: false, message, stepUp: true });
	if (error.kind === 'sessionRequired') return fail(403, { ok: false, message, sessionRequired: true });
	// 403 reauth_required: a fresh sign-in, not a step-up, clears it (admin-v1.yaml); the page offers "sign in again".
	if (error.kind === 'forbidden' && error.details.code === 'reauth_required') return fail(403, { ok: false, message, reauth: true });
	return fail(status, { ok: false, message });
}

/** The form fields that carry the step-up password and second-factor code; never echoed back, never logged. */
export const STEP_UP_FIELD = 'stepup_password';
export const STEP_UP_CODE_FIELD = 'stepup_code';
/** 401 codes of POST /step-up that refuse the person's proof, not the panel's credential. */
const STEP_UP_REFUSALS = new Set(['invalid_credentials', 'mfa_required', 'invalid_code']);

/**
 * A privilege change (SPEC-ENTERPRISE §15.2). Without a password it runs like `act`; a 428 step_up_required asks the
 * page for the password (`stepUp: true`). With one (the same form sent again), the BFF first calls POST /step-up
 * {password, method?, code?}, which marks the session for 5 minutes, then sends the change again. A refused step-up
 * never signs the panel out (it is the person's password, not the credential); 401 mfa_required asks for the code
 * too (`stepUpCode: true`). A change refused after the step-up was accepted says so (`passed: true`).
 */
export async function privileged(
	event: Context,
	data: FormData,
	success: string,
	run: (api: AdminClient) => Promise<unknown>,
	overrides: Partial<Record<AdminErrorKind, string>> = {},
	onError?: (error: AdminError) => Promise<ActionFailure<Failure> | undefined> | ActionFailure<Failure> | undefined
): Promise<ActResult> {
	const session = requireSession(event);
	const password = field(data, STEP_UP_FIELD);
	const code = field(data, STEP_UP_CODE_FIELD).replace(/[\s-]/g, '');
	const api = clientFor(session.token, addressOf(event));
	const m = event.locals.t.errors;
	if (password) {
		if (password.length > 1024 || code.length > 32) return fail(400, { ok: false, message: m.stepUpFailed, stepUp: true });
		try {
			const factor = code ? { method: /^\d{6}$/.test(code) ? ('totp' as const) : ('recovery' as const), code } : undefined;
			await api.stepUp(password, factor);
		} catch (error) {
			if (!(error instanceof AdminError)) throw error;
			// The credential itself died (revoked, expired, or ended after too many wrong step-ups): sign out as usual.
			if (error.kind === 'unauthorized' && !STEP_UP_REFUSALS.has(error.details.code ?? '')) signOut(event, session);
			return stepUpFailure(event, error);
		}
	}
	try {
		await run(api);
		return { ok: true, message: success };
	} catch (error) {
		if (!(error instanceof AdminError)) throw error;
		if (error.kind === 'unauthorized') signOut(event, session);
		const refused = (await onError?.(error)) ?? failureOf(event, error, overrides);
		// The password was accepted and a code works once: the page must not send them again with the corrected form.
		return password && refused.data?.stepUp !== true ? fail(refused.status, { ...refused.data, ok: false as const, message: refused.data?.message ?? '', passed: true }) : refused;
	}
}

/** Why a step-up was refused, as a failure that keeps the password field open. */
function stepUpFailure(event: Context, error: AdminError): ActionFailure<Failure> {
	const m = event.locals.t.errors;
	const code = error.details.code;
	if (error.kind === 'rateLimited') return fail(429, { ok: false, message: adminErrorMessage(error, {}, event.locals.t), stepUp: true });
	if (code === 'mfa_required') return fail(401, { ok: false, message: m.stepUpNeedsCode, stepUp: true, stepUpCode: true });
	if (code === 'invalid_code') return fail(401, { ok: false, message: m.stepUpBadCode, stepUp: true, stepUpCode: true });
	if (error.kind === 'conflict') return fail(403, { ok: false, message: m.sessionRequired, sessionRequired: true });
	if (error.kind === 'notFound') return fail(428, { ok: false, message: m.stepUpUnavailable, stepUp: true });
	return fail(401, { ok: false, message: m.stepUpFailed, stepUp: true });
}

/** Whether this panel session is a person (lps_) rather than an lpa_ token: some routes need one (§15.1). */
export function isPerson(event: Pick<Context, 'locals'>): boolean {
	return event.locals.session?.meta.kind === 'session';
}

export function invalid(message: string, extra: Record<string, unknown> = {}): ActionFailure<Failure> {
	return fail(400, { ok: false, message, ...extra });
}

export function field(data: FormData, name: string): string {
	const value = data.get(name);
	return typeof value === 'string' ? value : '';
}
