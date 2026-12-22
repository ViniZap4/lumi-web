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

// jsdom has no showModal/close.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
	this.setAttribute('open', '');
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
	this.removeAttribute('open');
	this.dispatchEvent(new Event('close'));
};

function render(folders: FolderState, vault: { slug: string; kind: 'standard' | 'personal' | 'group' | 'org' | null; mirror?: boolean } | null = null) {
	app = mount(FolderRules, {
		target: document.body,
		props: { folders, users: new Map([[USER, 'ana']]), groups: new Map([[GROUP, 'Financeiro']]), vault }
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
						{ subjectKind: 'user', subjectId: USER, subjectRef: null, level: 'write' },
						{ subjectKind: 'group', subjectId: GROUP, subjectRef: null, level: 'read' },
						{ subjectKind: 'org', subjectId: null, subjectRef: null, level: 'read' }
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
		expect(rows[0].textContent).toContain('grupo Financeiro: leitura');
		expect(rows[0].textContent).toContain('Organização');
		expect(rows[0].querySelector('td.value')?.textContent).toBe('7 notas');
		expect(rows[1].textContent).toContain('Só o dono');
		expect(body.querySelector(`a[href="/grupos/${GROUP}"]`)).not.toBeNull();
		expect(body.querySelectorAll('button, form')).toHaveLength(0);
	});

	it('shows the empty, unavailable, personal and error states', () => {
		expect(render({ state: 'ok', rules: [] }).textContent).toContain('Nenhuma pasta restrita');
		unmount(app!);
		expect(render({ state: 'unavailable' }).textContent).toContain('ainda não informa');
		unmount(app!);
		expect(render({ state: 'personal' }).textContent).toContain('Livro pessoal');
		unmount(app!);
		const err = render({ state: 'error' });
		expect(err.querySelector('[role="alert"]')?.textContent).toContain('Não foi possível');
	});

	const rule = {
		id: '33333333-4444-4555-8666-777777777777',
		prefix: 'financeiro/',
		notes: 2,
		acl: [{ subjectKind: 'user' as const, subjectId: USER, subjectRef: null, level: 'write' as const }]
	};

	it('offers create, a manager and a typed delete on group and org books only; never an edit', () => {
		const body = render({ state: 'ok', rules: [rule] }, { slug: 'fin', kind: 'org' });
		const labels = [...body.querySelectorAll('section button')].map((b) => b.textContent?.trim());
		expect(labels).toEqual(['Nova regra', 'Gestor', 'Apagar']);
		expect(body.textContent).toContain('gestores dela, no app');
		const del = body.querySelector<HTMLButtonElement>('button[data-key="d"]')!;
		expect(del.hasAttribute('data-opens-confirm')).toBe(true);
		del.click();
		flushSync();
		const dialog = [...document.querySelectorAll('dialog')].find((d) => d.hasAttribute('open'))!;
		expect(dialog.querySelector('form')?.getAttribute('action')).toBe('?/folderDelete');
		expect(dialog.querySelector<HTMLButtonElement>('button[type=submit]')!.disabled).toBe(true);
		unmount(app!);
		const group = render({ state: 'ok', rules: [rule] }, { slug: 'fin', kind: 'group' });
		expect([...group.querySelectorAll('section button')]).toHaveLength(3);
	});

	it('standard and mirror books are read-only states with a note, not errors', () => {
		for (const [vault, note] of [
			[{ slug: 'fin', kind: 'standard' as const }, 'Livro padrão'],
			[{ slug: 'fin', kind: null }, 'Livro padrão'],
			[{ slug: 'fin', kind: 'org' as const, mirror: true }, 'Espelho de outro servidor']
		] as const) {
			const body = render({ state: 'ok', rules: [rule] }, vault);
			expect(body.querySelectorAll('button')).toHaveLength(0);
			expect(body.querySelector('.read-only')?.textContent).toContain(note);
			expect(body.querySelector('[role="alert"]')).toBeNull();
			expect(body.textContent).toContain('financeiro/');
			unmount(app!);
			app = null;
		}
	});

	it('the rule form starts with one manager row and stays disabled until a subject is picked', () => {
		const body = render({ state: 'ok', rules: [] }, { slug: 'fin', kind: 'org' });
		body.querySelector<HTMLButtonElement>('section button')!.click();
		flushSync();
		const dialog = [...document.querySelectorAll('dialog')].find((d) => d.hasAttribute('open'))!;
		expect(dialog.querySelectorAll('select[name=acl_kind]')).toHaveLength(1);
		expect(dialog.querySelector<HTMLSelectElement>('select[name=acl_level]')!.value).toBe('write');
		const submit = dialog.querySelector<HTMLButtonElement>('button[type=submit]')!;
		const prefix = dialog.querySelector<HTMLInputElement>('input[name=prefix]')!;
		prefix.value = 'RH/';
		prefix.dispatchEvent(new Event('input', { bubbles: true }));
		flushSync();
		expect(submit.disabled).toBe(true);
		const subject = dialog.querySelector<HTMLSelectElement>('select[name=acl_subject]')!;
		subject.value = USER;
		subject.dispatchEvent(new Event('change', { bubbles: true }));
		flushSync();
		expect(submit.disabled).toBe(false);
	});

	it('never offers writes on a personal book; rules with subjects of another server still list', () => {
		expect(render({ state: 'personal' }, { slug: 'p', kind: 'personal' }).querySelectorAll('button')).toHaveLength(0);
		unmount(app!);
		const remote = { ...rule, acl: [...rule.acl, { subjectKind: 'remote_user' as const, subjectId: null, subjectRef: 'ana@https://p.example', level: 'read' as const }] };
		const body = render({ state: 'ok', rules: [remote] }, { slug: 'fin', kind: 'org' });
		expect(body.textContent).toContain('ana@https://p.example');
		expect([...body.querySelectorAll('section button')].map((b) => b.textContent?.trim())).toEqual(['Nova regra', 'Gestor', 'Apagar']);
	});
});
