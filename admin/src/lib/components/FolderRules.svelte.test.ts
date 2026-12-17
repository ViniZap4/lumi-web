import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import FolderRules from './FolderRules.svelte';
import type { FolderState } from '../folders.ts';

const USER = '6f1c2a8e-4b1d-4c3e-9a7b-1d2e3f4a5b6c';
const GROUP = '22222222-3333-4444-8555-666666666666';

let app: Record<string, unknown> | null = null;
afterEach(() => {
	if (app) unmount(app);
	app = null;
	document.body.innerHTML = '';
});

function render(folders: FolderState) {
	app = mount(FolderRules, {
		target: document.body,
		props: { folders, users: new Map([[USER, 'ana']]), groups: new Map([[GROUP, 'Financeiro']]) }
	});
	flushSync();
	return document.body;
}

describe('FolderRules', () => {
	it('lists prefix, subjects with level and note count, read-only', () => {
		const body = render({
			state: 'ok',
			rules: [
				{
					id: '33333333-4444-4555-8666-777777777777',
					prefix: 'financeiro/',
					notes: 7,
					acl: [
						{ subjectKind: 'user', subjectId: USER, level: 'write' },
						{ subjectKind: 'group', subjectId: GROUP, level: 'read' },
						{ subjectKind: 'org', subjectId: null, level: 'read' }
					]
				},
				{ id: '44444444-5555-4666-8777-888888888888', prefix: 'rh/', notes: 0, acl: [] }
			]
		});
		const rows = body.querySelectorAll('tbody tr');
		expect(rows).toHaveLength(2);
		expect(rows[0].textContent).toContain('financeiro/');
		expect(rows[0].textContent).toContain('ana');
		expect(rows[0].textContent).toContain('escrita');
		expect(rows[0].textContent).toContain('Financeiro');
		expect(rows[0].textContent).toContain('Organização');
		expect(rows[0].querySelector('td.num')?.textContent).toBe('7');
		expect(rows[1].textContent).toContain('Só o dono');
		expect(body.querySelector(`a[href="/grupos/${GROUP}"]`)).not.toBeNull();
		expect(body.querySelectorAll('button, form')).toHaveLength(0);
	});

	it('shows the empty, unavailable, personal and error states', () => {
		expect(render({ state: 'ok', rules: [] }).textContent).toContain('Nenhuma pasta restrita');
		unmount(app!);
		expect(render({ state: 'unavailable' }).textContent).toContain('ainda não informa');
		unmount(app!);
		expect(render({ state: 'personal' }).textContent).toContain('Cofre pessoal');
		unmount(app!);
		const err = render({ state: 'error' });
		expect(err.querySelector('[role="alert"]')?.textContent).toContain('Não foi possível');
	});
});
