import { describe, it, expect, afterEach } from 'vitest';
import { resolveLocale, isLanguagePref } from './locale.ts';
import { interpolate, pluralize } from './format.ts';
import { setLocale, locale, plural, fmt, storedLanguage, namespace } from './core.svelte.ts';
import tc from './catalog/common.ts';
import { relTime } from '../reltime.ts';

afterEach(async () => {
  await setLocale('pt-BR');
});

describe('resolveLocale', () => {
  it('auto: pt* → pt-BR, anything else → English', () => {
    expect(resolveLocale('auto', ['pt-BR'])).toBe('pt-BR');
    expect(resolveLocale('auto', ['pt'])).toBe('pt-BR');
    expect(resolveLocale('auto', ['pt-PT', 'en'])).toBe('pt-BR');
    expect(resolveLocale('auto', ['en-US', 'pt-BR'])).toBe('en');
    expect(resolveLocale('auto', ['es-AR'])).toBe('en');
    expect(resolveLocale('auto', ['ptx'])).toBe('en');
    expect(resolveLocale('auto', [])).toBe('en');
  });
  it('an explicit choice wins over the browser', () => {
    expect(resolveLocale('en', ['pt-BR'])).toBe('en');
    expect(resolveLocale('pt-BR', ['en-US'])).toBe('pt-BR');
  });
  it('the test setup pins the browser to pt-BR', () => {
    expect(resolveLocale('auto')).toBe('pt-BR');
  });
  it('validates the setting', () => {
    expect(isLanguagePref('auto')).toBe(true);
    expect(isLanguagePref('es')).toBe(false);
  });
  it('reads the saved preference from the editor settings', () => {
    const st = { getItem: (k: string) => (k === 'lumi.v2.editor' ? '{"language":"en"}' : null) };
    expect(storedLanguage(st)).toBe('en');
    expect(storedLanguage({ getItem: () => '{nope' })).toBe('auto');
    expect(storedLanguage({ getItem: () => '{"language":"fr"}' })).toBe('auto');
  });
});

describe('format', () => {
  it('interpolates named params and leaves unknown ones', () => {
    expect(interpolate('{a} e {b} {c}', { a: 1, b: 'x' })).toBe('1 e x {c}');
  });
  it('plurals follow Intl.PluralRules per locale', () => {
    const f = { one: '{n} nota', other: '{n} notas' };
    expect(pluralize('pt-BR', f, 1)).toBe('1 nota');
    expect(pluralize('pt-BR', f, 0)).toBe('0 notas');
    expect(pluralize('pt-BR', f, 2)).toBe('2 notas');
    expect(pluralize('en', { one: '{n} note', other: '{n} notes' }, 1)).toBe('1 note');
    expect(pluralize('en', { one: '{n} note', other: '{n} notes' }, 0)).toBe('0 notes');
    expect(pluralize('en', { zero: 'no notes', one: '{n} note', other: '{n} notes' }, 0)).toBe('no notes');
  });
});

describe('runtime', () => {
  it('switches catalogs live and sets <html lang>', async () => {
    expect(locale()).toBe('pt-BR');
    expect(tc.action.cancel).toBe('Cancelar');
    expect(plural(tc.count.notes, 3)).toBe('3 notas');
    await setLocale('en');
    expect(locale()).toBe('en');
    expect(tc.action.cancel).toBe('Cancel');
    expect(plural(tc.count.notes, 1)).toBe('1 note');
    expect(fmt(tc.reltime.minutes, { n: 5 })).toBe('5 min ago');
    if (typeof document !== 'undefined') expect(document.documentElement.lang).toBe('en');
  });
  it('falls back to pt-BR for a namespace without an English catalog', async () => {
    const t = namespace('no-such-namespace', { hi: 'oi' });
    await setLocale('en');
    expect(t.hi).toBe('oi');
  });
});

describe('relTime', () => {
  const now = Date.parse('2026-12-04T12:00:00Z');
  const ago = (s: number) => new Date(now - s * 1000).toISOString();
  it('pt-BR', () => {
    expect(relTime(ago(10), now)).toBe('agora');
    expect(relTime(ago(300), now)).toBe('há 5 min');
    expect(relTime(ago(3 * 3600), now)).toBe('há 3 h');
    expect(relTime(ago(30 * 3600), now)).toBe('ontem');
    expect(relTime(ago(4 * 86400), now)).toBe('há 4 dias');
    expect(relTime('2026-11-12T12:00:00Z', now)).toBe('12 nov');
    expect(relTime('2025-11-12T12:00:00Z', now)).toBe('12 nov 2025');
  });
  it('English', async () => {
    await setLocale('en');
    expect(relTime(ago(10), now)).toBe('now');
    expect(relTime(ago(300), now)).toBe('5 min ago');
    expect(relTime(ago(3 * 3600), now)).toBe('3 h ago');
    expect(relTime(ago(30 * 3600), now)).toBe('yesterday');
    expect(relTime(ago(4 * 86400), now)).toBe('4 days ago');
    expect(relTime('2026-11-12T12:00:00Z', now)).toBe('Nov 12');
    expect(relTime('2025-11-12T12:00:00Z', now)).toBe('Nov 12, 2025');
  });
});
