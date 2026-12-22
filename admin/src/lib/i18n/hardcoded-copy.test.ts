// Lint: no hard-coded pt-BR copy in the panel's .svelte and server .ts files (SPEC-ADMIN §5, same heuristic as the
// web client's): copy belongs in src/lib/i18n/catalog/<ns>.ts (+ .en.ts).
//   1. Read every src/**/*.svelte and non-test, non-catalog .ts as text; drop <style>, HTML and JS comments.
//   2. In markup, collect text between tags and quoted attribute values; in code and `{…}`, string literals.
//   3. Flag a string that looks Portuguese: a pt diacritic or a very common pt word as a whole word.
// Strings that are data, not copy (route names, cookie names), go in ALLOW as `file: substring`.
import { describe, expect, it } from 'vitest';

const svelte = import.meta.glob<string>('/src/**/*.svelte', { eager: true, query: '?raw', import: 'default' });
const ts = import.meta.glob<string>(
	['/src/**/*.ts', '!/src/**/*.test.ts', '!/src/lib/i18n/catalog/**', '!/src/lib/**/*.gen.ts', '!/src/test/**', '!/src/**/*.d.ts'],
	{ eager: true, query: '?raw', import: 'default' }
);

/** Known non-copy strings: `path` → substrings that may stay (`=x` means exactly `x`). */
const ALLOW: Record<string, readonly string[]> = {
	// Query keys and form field names are pt-BR identifiers, never translated.
	'/src/lib/audit.ts': ['=usuario', '=cofre', '=acao'],
	'/src/lib/server/audit.ts': ['=cofre'],
	'/src/routes/(painel)/auditoria/+page.svelte': ['=cofre'],
	'/src/routes/(painel)/convites/+page.svelte': ['=cofre'],
	'/src/routes/(painel)/convites/+page.server.ts': ['=cofre'],
	'/src/routes/(painel)/federacoes/+page.server.ts': ['=cofre'],
	'/src/routes/(painel)/federacoes/+page.svelte': ['=cofre'],
	'/src/lib/server/access.ts': ['=cofre'],
	// API field names (SPEC-ENTERPRISE §6.1), not copy ("no" reads as the pt word).
	'/src/lib/components/BookPeople.svelte': ['=no_inherit'],
	'/src/routes/(painel)/cofres/[id]/+page.server.ts': ['=no_inherit'],
	'/src/routes/(painel)/acesso/+page.svelte': ['=cofre'],
	'/src/routes/(painel)/usuarios/+page.server.ts': ['=nova'],
	// The registration regex works on lower-case letters of any language.
	'/src/routes/entrar/+page.server.ts': ['\\p{Ll}\\p{Nd}']
};

function allowed(path: string, s: string): boolean {
	return (ALLOW[path] ?? []).some((a) => (a.startsWith('=') ? s === a.slice(1) : s.includes(a)));
}

const PT_CHARS = /[ãõçáéíóúâêôàÃÕÇÁÉÍÓÚÂÊÔÀ]/;
const PT_WORDS =
	/(?:^|[^\p{L}])(não|nenhum|nenhuma|nota|notas|livro|livros|cofre|cofres|abrir|fechar|salvar|apagar|cancelar|entrar|sair|pasta|conta|contas|novo|nova|sem|para|com|uma|do|da|dos|das|ao|no|na|em)(?=$|[^\p{L}])/iu;

export function looksPortuguese(s: string): boolean {
	const t = s.trim();
	if (!t || !/\p{L}{2}/u.test(t)) return false;
	// Paths, URLs and kebab-case tokens (`/cofres/`, `no-store`) are identifiers, not sentences.
	if (/^(?:\/|https:\/\/)/.test(t) || (!/\s/.test(t) && t.includes('-') && !PT_CHARS.test(t))) return false;
	return PT_CHARS.test(t) || PT_WORDS.test(t);
}

function stripJsComments(js: string): string {
	return js.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
}

function literals(js: string): string[] {
	const out: string[] = [];
	const re = /'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g;
	for (const m of js.matchAll(re)) out.push(m[1] ?? m[2] ?? (m[3] ?? '').replace(/\$\{[^}]*\}/g, ' '));
	return out;
}

export function findCopy(src: string): string[] {
	const out: string[] = [];
	let s = src.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<!--[\s\S]*?-->/g, '');
	s = s.replace(/<script[^>]*>([\s\S]*?)<\/script>/g, (_, js: string) => {
		out.push(...literals(stripJsComments(js)));
		return '';
	});
	s = s.replace(/\{([^{}]*)\}/g, (_, js: string) => {
		out.push(...literals(js));
		return ' ';
	});
	for (const m of s.matchAll(/>([^<>]+)</g)) out.push(m[1]);
	for (const m of s.matchAll(/\s[\w:-]+="([^"]*)"/g)) out.push(m[1]);
	return out.map((x) => x.replace(/\s+/g, ' ').trim()).filter(looksPortuguese);
}

describe('no hard-coded pt-BR copy', () => {
	it('the heuristic flags copy, not code', () => {
		expect(findCopy('<p>Nenhuma nota</p>')).toEqual(['Nenhuma nota']);
		expect(findCopy('<button title="Fechar">x</button>')).toEqual(['Fechar']);
		expect(findCopy("<script>const a = 'Sincronização';</script>")).toEqual(['Sincronização']);
		expect(findCopy('<p>{t.empty}</p><button class="btn sm">{c.action.cancel}</button>')).toEqual([]);
		expect(findCopy('<script>// não é copy\nconst x = 1;</script>')).toEqual([]);
	});

	it('every .svelte file reads its copy from the catalogs', () => {
		const offenders: string[] = [];
		for (const [path, src] of Object.entries(svelte)) {
			for (const s of findCopy(src)) if (!allowed(path, s)) offenders.push(`${path}: ${s.slice(0, 80)}`);
		}
		expect(offenders).toEqual([]);
	});

	it('server and library code reads its messages from the catalogs', () => {
		const offenders: string[] = [];
		for (const [path, src] of Object.entries(ts)) {
			for (const s of literals(stripJsComments(src)).map((x) => x.replace(/\s+/g, ' ').trim()).filter(looksPortuguese)) {
				if (!allowed(path, s)) offenders.push(`${path}: ${s.slice(0, 80)}`);
			}
		}
		expect(offenders).toEqual([]);
	});
});
