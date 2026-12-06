/**
 * The registration rules of lumi-server (internal/auth: canonicaliseUsername, ValidatePassword), checked before a
 * call so the common mistakes get a clear message. The server stays the authority and checks again.
 */

import { type Bundle, pt } from './i18n/index.ts';

export function normalizeUsername(raw: string): string {
	return raw.trim().toLowerCase();
}

/** Null when it fits, else the reason (pt-BR unless a bundle is given). */
export function usernameProblem(raw: string, t: Bundle = pt): string | null {
	const u = normalizeUsername(raw);
	if (u.length < 3 || u.length > 32) return t.errors.rules.usernameLength;
	if (!/^[a-z0-9_-]+$/.test(u)) return t.errors.rules.usernameChars;
	if (/^[-_]|[-_]$/.test(u)) return t.errors.rules.usernameEdges;
	return null;
}

export function passwordProblem(password: string, t: Bundle = pt): string | null {
	const bytes = new TextEncoder().encode(password).length;
	if (bytes > 72) return t.errors.rules.passwordBytes;
	const chars = [...password];
	if (chars.length < 8) return t.errors.rules.passwordShort;
	if (chars.every((c) => /\p{Nd}/u.test(c))) return t.errors.rules.passwordDigits;
	if (chars.every((c) => /\p{L}/u.test(c)) && chars.length < 10) {
		return t.errors.rules.passwordLetters;
	}
	return null;
}

export function displayNameProblem(name: string, t: Bundle = pt): string | null {
	return [...name].length > 80 ? t.errors.rules.displayName : null;
}

/**
 * The typed confirmation of a destructive action (ADR 0037 of porvia): the exact name of the target, ignoring
 * surrounding spaces. Case matters, except for usernames and slugs, which are lower-case anyway.
 */
export function confirmed(typed: string, expected: string): boolean {
	return expected !== '' && typed.trim() === expected;
}

/** Whether a password form (PasswordChoice) can be sent: generating always can, typing needs a valid matching pair. */
export function passwordReady(mode: string, password: string, repeat: string): boolean {
	return mode === 'gerar' || (passwordProblem(password) === null && password === repeat);
}
