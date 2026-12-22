import { afterEach, describe, expect, it } from 'vitest';
import { actionLetters, clearFilter, contextOf, copyValue, cursorRow, filterRows, findAction, moveIndex, parentPath, rowSubject, rowsOf, searchInput, setCursor } from './dom.ts';

afterEach(() => {
	document.body.innerHTML = '';
});

function page(html: string) {
	document.body.innerHTML = `<main id="conteudo"><h1>Usuário ana</h1>${html}</main>`;
}

describe('contexts and paths', () => {
	it('maps paths to contexts and parents', () => {
		expect(contextOf('/')).toBe('admin.list');
		expect(contextOf('/usuarios')).toBe('admin.list');
		expect(contextOf('/usuarios/abc')).toBe('admin.detail');
		expect(contextOf('/auditoria')).toBe('admin.audit');
		expect(parentPath('/usuarios/abc')).toBe('/usuarios');
		expect(parentPath('/usuarios')).toBeNull();
	});
	it('moves the cursor index with clamping and a null start', () => {
		expect(moveIndex(null, 1, 5)).toBe(0);
		expect(moveIndex(null, -1, 5)).toBe(4);
		expect(moveIndex(3, 9, 5)).toBe(4);
		expect(moveIndex(1, -9, 5)).toBe(0);
		expect(moveIndex(null, 1, 0)).toBe(-1);
	});
});

describe('rows, cursor and filter', () => {
	const table = `<table><tbody>
		<tr data-copy="u1"><td class="primary">ana</td><td>ativo</td></tr>
		<tr data-copy="u2"><td class="primary">bruno</td><td>bloqueado</td></tr>
		<tr data-copy="u3"><td class="primary">carla</td><td>ativo</td></tr></tbody></table>`;
	it('keeps one cursor row with aria-selected', () => {
		page(table);
		const rows = rowsOf();
		expect(rows).toHaveLength(3);
		setCursor(document, rows[1]);
		setCursor(document, rows[2]);
		expect(cursorRow()).toBe(rows[2]);
		expect(document.querySelectorAll('[aria-selected="true"]')).toHaveLength(1);
		expect(rowSubject(rows[2])).toBe('carla');
		expect(copyValue(rows[2], '/usuarios')).toBe('u3');
		setCursor(document, null);
		expect(cursorRow()).toBeNull();
	});
	it('filters by every word, hides the rest and restores them', () => {
		page(table);
		expect(filterRows(document, 'ativo')).toEqual({ shown: 2, total: 3 });
		expect(rowsOf()).toHaveLength(2);
		expect(filterRows(document, 'ativo bruno')).toEqual({ shown: 0, total: 3 });
		clearFilter(document);
		expect(rowsOf()).toHaveLength(3);
	});
	it('what a row opened in place follows that row, and is none for the cursor or the count', () => {
		page('<table><tbody><tr id="a"><td>ana</td></tr><tr id="p" data-part><td>opções</td></tr><tr id="b"><td>bruno</td></tr></tbody></table>');
		const ids = () => rowsOf().map((r) => r.id);
		const part = document.getElementById('p')!;
		expect(ids()).toEqual(['a', 'b']);
		expect(filterRows(document, 'bruno')).toEqual({ shown: 1, total: 2 });
		expect(part.hidden).toBe(true);
		expect(filterRows(document, 'ana')).toEqual({ shown: 1, total: 2 });
		expect(part.hidden).toBe(false);
		filterRows(document, 'bruno');
		clearFilter(document);
		expect(part.hidden).toBe(false);
		expect(ids()).toEqual(['a', 'b']);
	});
	it('finds the server search field and falls back to the page id on detail pages', () => {
		page(`<form><input type="search"></form>`);
		expect(searchInput()).not.toBeNull();
		expect(copyValue(null, '/usuarios/abc')).toBe('abc');
		expect(copyValue(null, '/usuarios')).toBeNull();
	});
});

describe('findAction: no control runs unless the page marked it', () => {
	it('ignores an unmarked data-key and a disabled control', () => {
		page(`<button data-key="d">Apagar</button><button data-key="d" data-opens-confirm disabled>Revogar</button>`);
		expect(findAction(document, null, 'd')).toBeNull();
	});
	it('returns the three marked kinds with their mode', () => {
		page(`<button data-key="d" data-opens-confirm>Desativar</button>
			<form><button type="submit" data-key="u" data-confirm>Desbloquear</button></form>
			<a href="/x" data-key="x" data-safe>CSV</a>`);
		expect(findAction(document, null, 'd')?.mode).toBe('opens');
		expect(findAction(document, null, 'u')?.mode).toBe('confirm');
		expect(findAction(document, null, 'x')?.mode).toBe('safe');
		expect(findAction(document, null, 'r')).toBeNull();
	});
	it('prefers the cursor row, and page-level controls never come from inside another row', () => {
		page(`<button data-key="d" data-opens-confirm id="page">Apagar o livro</button>
			<table><tbody>
			<tr id="a"><td><button data-key="d" data-opens-confirm id="ba">Revogar</button></td></tr>
			<tr id="b"><td>sem ação</td></tr></tbody></table>`);
		const [a, b] = rowsOf();
		expect(findAction(document, a, 'd')?.el.id).toBe('ba');
		// On a row without the action the key does nothing: it must never reach the page's own destructive control.
		expect(findAction(document, b, 'd')).toBeNull();
		expect(findAction(document, null, 'd')?.el.id).toBe('page');
	});
	it('a read-only page control answers from any row; `a` and `m` ignore the row altogether', () => {
		page(`<a href="/x" data-key="x" data-safe>CSV</a><button data-key="a" data-opens-confirm id="add">Dar acesso</button>
			<button data-key="d" data-opens-confirm>Apagar</button><table><tbody><tr><td>linha</td></tr></tbody></table>`);
		const [row] = rowsOf();
		expect(findAction(document, row, 'x')?.mode).toBe('safe');
		expect(actionLetters(document, row)).toEqual(['x', 'a']);
		expect(actionLetters(document, null)).toEqual(['d', 'x', 'a']);
	});
});
