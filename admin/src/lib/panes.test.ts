import { describe, expect, it } from 'vitest';
import { besideHref, listAddress, listQuery, splitOf, withQuery } from './panes.ts';

describe('a list beside its pages', () => {
	it('is found from the list and from what it opens', () => {
		expect(splitOf('/usuarios')).toBe('/usuarios');
		expect(splitOf('/usuarios/abc')).toBe('/usuarios');
		expect(splitOf('/cofres/abc')).toBe('/cofres');
		expect(splitOf('/grupos')).toBe('/grupos');
		expect(splitOf('/usuariosx')).toBeNull();
		expect(splitOf('/sessoes')).toBeNull();
	});
	it('keeps its search through the page it opens and back', () => {
		const query = listQuery({ busca: 'ana & bia', estado: null, apos: undefined });
		const page = new URL(besideHref('/usuarios/1', query), 'https://x.example');
		expect(listAddress(page, false).searchParams.get('busca')).toBe('ana & bia');
		expect(withQuery('/usuarios', query)).toBe('/usuarios?busca=ana+%26+bia');
		expect(besideHref('/usuarios/1', '')).toBe('/usuarios/1');
	});
	it('never reads the search of the page beside it, nor an endless one', () => {
		expect(listAddress(new URL('https://x.example/usuarios/1?busca=livro'), false).searchParams.has('busca')).toBe(false);
		expect(listAddress(new URL(`https://x.example/usuarios/1?lista=busca%3D${'a'.repeat(700)}`), false).search).toBe('');
	});
});
