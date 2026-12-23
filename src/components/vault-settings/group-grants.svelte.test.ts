// @vitest-environment jsdom
//
// Groups in Pessoas (SPEC-ENTERPRISE §6.1): hidden when the server has no
// grants route (no organization); lists group and org grants; add and
// remove for members.manage; a 428 step_up_required asks the password
// inline and retries (§13.4).

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';
import { ApiError } from '../../lib/types.ts';
import { setLocale } from '../../lib/i18n/core.svelte.ts';

const api = vi.hoisted(() => ({
  listGrants: vi.fn(),
  listGroups: vi.fn(),
  putGrant: vi.fn(),
  deleteGrant: vi.fn(),
  stepUp: vi.fn(),
}));
vi.mock('../../lib/enterprise-api.ts', () => api);

import GroupGrants from './GroupGrants.svelte';

let target: HTMLElement;
let cmp: Record<string, any> | null = null;
const roles = [{ id: 'r-ed', name: 'Editor' }, { id: 'r-vw', name: 'Viewer' }] as any;

async function settle(): Promise<void> {
  for (let i = 0; i < 4; i++) {
    await tick();
    await new Promise((r) => setTimeout(r, 0));
  }
  flushSync();
}

function choose(sel: HTMLSelectElement, value: string): void {
  sel.value = value;
  sel.dispatchEvent(new Event('change'));
  flushSync();
}

async function render(canManage: boolean) {
  cmp = mount(GroupGrants, { target, props: { vaultID: 'v1', canManage, roles } });
  await settle();
}

beforeEach(() => {
  for (const f of Object.values(api)) f.mockReset();
  target = document.createElement('div');
  document.body.appendChild(target);
});
afterEach(() => {
  if (cmp) unmount(cmp);
  cmp = null;
  target.remove();
});

const grant = { id: 'g1', subject_kind: 'group', subject_id: 'grp-eng', role_id: 'r-ed', role: 'Editor', no_inherit: false, created_at: '', group: { slug: 'engenharia', name: 'Engenharia' } };

describe('GroupGrants', () => {
  it('stays hidden when the server has no organization (404)', async () => {
    api.listGrants.mockRejectedValue(new ApiError(404, { error: 'not_found' }));
    await render(true);
    expect(target.querySelector('[data-testid="book-grants"]')).toBeNull();
  });

  it('lists grants read-only without members.manage', async () => {
    api.listGrants.mockResolvedValue([grant, { ...grant, id: 'g2', subject_kind: 'org', subject_id: null, group: undefined, role: 'Viewer' }]);
    await render(false);
    const rows = [...target.querySelectorAll('[data-testid="grant-row"]')].map((r) => r.textContent?.replace(/\s*·\s*/g, ' · ').replace(/\s+/g, ' ').trim());
    expect(rows).toEqual(['Engenharia engenharia · Editor', 'Toda a organização Viewer']);
    expect(target.querySelector('select')).toBeNull();
    expect(api.listGroups).not.toHaveBeenCalled();
  });

  it('a role that is not in this book is not kept', async () => {
    api.listGrants.mockResolvedValue([]);
    api.listGroups.mockResolvedValue([{ id: 'grp-ops', slug: 'ops', name: 'Operações' }]);
    const props = $state({ vaultID: 'v1', canManage: true, roles });
    cmp = mount(GroupGrants, { target, props });
    await settle();
    const sel = () => target.querySelectorAll('select')[1]!;
    expect(sel().value).toBe('');
    choose(sel(), 'r-ed');
    expect(sel().value).toBe('r-ed');
    props.roles = [{ id: 'b-vw', name: 'Viewer' }, { id: 'b-ed', name: 'Editor' }] as any;
    await settle();
    expect(sel().value).toBe(''); // none, not the book's own Editor
  });

  it('adds a group grant; a 428 asks the password and retries', async () => {
    api.listGrants.mockResolvedValue([]);
    api.listGroups.mockResolvedValue([{ id: 'grp-ops', slug: 'ops', name: 'Operações' }]);
    api.putGrant.mockRejectedValueOnce(new ApiError(428, { error: 'step_up_required' })).mockResolvedValueOnce({});
    api.stepUp.mockResolvedValue({ expires_at: '' });
    await render(true);
    const [groupSel, roleSel] = target.querySelectorAll('select');
    choose(groupSel!, 'grp-ops');
    choose(roleSel!, 'r-ed');
    (target.querySelector('.add button') as HTMLButtonElement).click();
    await settle();
    const form = target.querySelector('[data-testid="step-up"]') as HTMLFormElement;
    expect(form).not.toBeNull();
    const pw = form.querySelector('input[type="password"]') as HTMLInputElement;
    pw.value = 'segredo';
    pw.dispatchEvent(new Event('input'));
    flushSync();
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
    for (let i = 0; i < 20 && api.putGrant.mock.calls.length < 2; i++) await settle();
    expect(api.stepUp).toHaveBeenCalledWith('v1', { password: 'segredo' });
    expect(api.putGrant).toHaveBeenCalledTimes(2);
    expect(api.putGrant).toHaveBeenLastCalledWith('v1', { subject_kind: 'group', subject_id: 'grp-ops', role_id: 'r-ed' });
    expect(target.querySelector('[data-testid="step-up"]')).toBeNull();
  });

  it('remove needs an inline confirm', async () => {
    api.listGrants.mockResolvedValue([grant]);
    api.listGroups.mockResolvedValue([]);
    api.deleteGrant.mockResolvedValue(undefined);
    await render(true);
    const btn = target.querySelector('.row-actions .danger') as HTMLButtonElement;
    btn.click();
    flushSync();
    expect(api.deleteGrant).not.toHaveBeenCalled();
    (target.querySelector('.row-actions .danger') as HTMLButtonElement).click();
    await settle();
    expect(api.deleteGrant).toHaveBeenCalledWith('v1', 'g1');
  });

  // §22.2 rule 1: the server masks the group with a fixed pt-BR name.
  describe('masked rows', () => {
    const masked = (id: string, name: string) => ({ ...grant, id, subject_id: null, group: { slug: '', name } });
    const names = () => [...target.querySelectorAll('[data-testid="grant-row"] .name')].map((x) => x.textContent);
    afterEach(() => setLocale('pt-BR'));

    it.each([
      ['pt-BR', ['Grupo de outra organização', 'Outro grupo', 'Engenharia', 'Grupo de outra organização']],
      ['en', ['Group of another organization', 'Another group', 'Engenharia', 'Grupo de outra organização']],
    ] as const)('are named in %s; a real group of that name keeps it', async (lang, want) => {
      await setLocale(lang);
      api.listGrants.mockResolvedValue([
        masked('a', 'Grupo de outra organização'),
        masked('b', 'Outro grupo'),
        { ...grant, id: 'c', other_org: true },
        { ...grant, id: 'd', group: { slug: 'x', name: 'Grupo de outra organização' } },
      ]);
      await render(false);
      expect(names()).toEqual(want);
      // A real name (a server admin gets it) carries the mark; the others say it already.
      const marks = [...target.querySelectorAll('[data-testid="grant-row"]')].map((r) => r.querySelector('[data-testid="grant-other-org"]')?.textContent);
      expect(marks).toEqual([undefined, undefined, lang === 'en' ? 'Another organization' : 'Outra organização', undefined]);
    });

    it.each([
      ['pt-BR', ['Toda a organização', 'Outra organização', 'Grupo de outra organização', 'Outro grupo']],
      ['en', ['The whole organization', 'Another organization', 'Group of another organization', 'Another group']],
    ] as const)('other_org decides, whatever name came with it (%s)', async (lang, want) => {
      await setLocale(lang);
      const org = { ...grant, subject_kind: 'org', subject_id: null, group: undefined };
      api.listGrants.mockResolvedValue([
        { ...org, id: 'a' },
        { ...org, id: 'b', other_org: true },
        { ...masked('c', 'Outro grupo'), other_org: true },
        masked('d', 'Outro grupo'),
      ]);
      await render(false);
      expect(names()).toEqual(want);
    });

    it('a grant a former organization left does not hide the choice of the whole organization', async () => {
      const org = { ...grant, subject_kind: 'org', subject_id: null, group: undefined };
      api.listGroups.mockResolvedValue([]);
      api.listGrants.mockResolvedValue([{ ...org, id: 'b', other_org: true }]);
      await render(true);
      expect(target.querySelector('option[value="org"]')).not.toBeNull();
      unmount(cmp!);
      api.listGrants.mockResolvedValue([{ ...org, id: 'a' }]);
      await render(true);
      expect(target.querySelector('option[value="org"]')).toBeNull();
    });

    it('may go: it is removed by the grant id', async () => {
      api.listGrants.mockResolvedValue([masked('a', 'Grupo de outra organização')]);
      api.listGroups.mockResolvedValue([]);
      api.deleteGrant.mockResolvedValue(undefined);
      await render(true);
      (target.querySelector('.row-actions .danger') as HTMLButtonElement).click();
      flushSync();
      expect(target.textContent).toContain('Tirar o acesso de Grupo de outra organização?');
      (target.querySelector('.row-actions .danger') as HTMLButtonElement).click();
      await settle();
      expect(api.deleteGrant).toHaveBeenCalledWith('v1', 'a');
    });
  });

  it('a refusal reads as a sentence, not as the server detail', async () => {
    api.listGrants.mockResolvedValue([grant]);
    api.listGroups.mockResolvedValue([]);
    api.deleteGrant.mockRejectedValue(new ApiError(409, { error: 'org_mismatch', detail: '2 grants or folder rows name groups' }));
    await render(true);
    for (let i = 0; i < 2; i++) {
      (target.querySelector('.row-actions .danger') as HTMLButtonElement).click();
      await settle();
    }
    expect(target.querySelector('.error')?.textContent).toBe('Este livro tem pessoas, grupos ou regras de pasta de outra organização: tire-os antes de continuar.');
  });
});
