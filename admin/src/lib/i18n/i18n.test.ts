import { describe, expect, it } from 'vitest';
import { AdminError, adminErrorMessage } from '../admin.ts';
import { passwordProblem } from '../rules.ts';
import { fmt, plural } from './format.ts';
import { loadBundle } from './index.ts';
import { langPrefOf, resolveLocale } from './locale.ts';
import { parts } from './slots.ts';

describe('locale resolution', () => {
	it('only the known cookie values count', () => {
		expect(langPrefOf('en')).toBe('en');
		expect(langPrefOf('pt-BR')).toBe('pt-BR');
		expect(langPrefOf('"><script>')).toBe('auto');
		expect(langPrefOf(undefined)).toBe('auto');
	});

	it('auto follows the first Accept-Language entry: pt* is pt-BR, the rest English', () => {
		expect(resolveLocale('auto', 'pt-PT,pt;q=0.9,en;q=0.8')).toBe('pt-BR');
		expect(resolveLocale('auto', 'en-US,en;q=0.9,pt;q=0.5')).toBe('en');
		expect(resolveLocale('auto', 'es-ES')).toBe('en');
		expect(resolveLocale('auto', null)).toBe('pt-BR');
		expect(resolveLocale('en', 'pt-BR')).toBe('en');
		expect(resolveLocale('pt-BR', 'en')).toBe('pt-BR');
	});
});

describe('formatting', () => {
	it('interpolates and picks plural forms per locale', () => {
		expect(fmt('{a} e {b}', { a: 1, b: 'x' })).toBe('1 e x');
		const forms = { one: '{n} nota', other: '{n} notas' };
		expect(plural('pt-BR', forms, 0)).toBe('0 notas');
		expect(plural('pt-BR', forms, 1)).toBe('1 nota');
		expect(plural('en', { one: '{n} note', other: '{n} notes' }, 2)).toBe('2 notes');
	});

	it('splits a message around its slots', () => {
		expect(parts('a {x} b')).toEqual([{ text: 'a ' }, { slot: 'x' }, { text: ' b' }]);
	});
});

describe('messages in the request language', () => {
	it('API errors and rule problems come in English when asked, pt-BR by default', async () => {
		const en = await loadBundle('en');
		const err = new AdminError('notFound', 404);
		expect(adminErrorMessage(err)).toContain('Não encontrado');
		expect(adminErrorMessage(err, {}, en)).toBe('Not found: it may already have been deleted.');
		expect(passwordProblem('123', en)).toBe('The password needs at least 8 characters.');
	});
});
