// @vitest-environment jsdom
//
// Book settings → Federation: mirror rows (M2: lag, pending deletes,
// erasure warning, integrity) and the mirror invite with publish
// consent (M3): the invite carries mode "mirror" + publish only after
// the owner ticks the consent; indexing is off by default.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';

vi.mock('../lib/api.ts', async (orig) => {
  const actual = await orig<typeof import('../lib/api.ts')>();
  return {
    ...actual,
    listVaultMembers: vi.fn(async () => [{ vault_id: 'v1', user_id: 'u1', role_id: 'r1', username: 'ana', display_name: 'Ana', role_name: 'Admin', capabilities: ['*'], joined_at: '' }]),
    listVaultRoles: vi.fn(async () => [{ id: 'r1', vault_id: 'v1', name: 'Admin', capabilities: ['*'], is_seed: true }]),
    listVaultInvites: vi.fn(async () => []),
    listFederations: vi.fn(async () => [
      { id: 'f1', vault_id: 'v1', role: 'home', peer_url: 'https://mirror.example', status: 'active', last_acked_seq: 0, created_at: '2026-11-01T00:00:00Z', mode: 'mirror', mirror_acked_seq: 95, head_seq: 100, lag_seq: 5, pending_deletes: 1, oldest_pending_delete_at: '2026-11-20T00:00:00Z', erasure_lagging: true },
    ]),
    listFederationInvites: vi.fn(async () => []),
    listFederatedMembers: vi.fn(async () => []),
    createFederationInvite: vi.fn(async () => ({ token: 'fed-tok', vault_id: 'v1', created_at: '', used: false, revoked: false })),
  };
});
const resume = vi.hoisted(() => vi.fn());
const stepUp = vi.hoisted(() => vi.fn(async (_v: string, _b: unknown) => ({ expires_at: '' })));
vi.mock('../lib/enterprise-api.ts', async (orig) => ({ ...(await orig<typeof import('../lib/enterprise-api.ts')>()), stepUp }));
vi.mock('../lib/multi-org-api.ts', () => ({ resumeFederation: resume }));
vi.mock('../lib/auth.svelte.ts', () => ({ auth: { user: { id: 'u1', username: 'ana' } } }));

import BookSettingsPage from './vault-settings/BookSettingsPage.svelte';
import * as api from '../lib/api.ts';
import { ApiError } from '../lib/types.ts';
import { vaults } from '../lib/vaults.svelte.ts';
import { federation } from '../lib/federation.svelte.ts';
import { vaultMembers } from '../lib/vaultmembers.svelte.ts';

let target: HTMLElement;
let cmp: Record<string, any> | null = null;
async function settle(): Promise<void> {
  for (let i = 0; i < 8; i++) {
    await Promise.resolve();
    await tick();
    await new Promise((r) => setTimeout(r, 0));
  }
  flushSync();
}
const btn = (text: string) => [...target.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith(text)) as HTMLButtonElement;
const q = <T extends Element = HTMLInputElement>(id: string) => target.querySelector<T>(`[data-testid="${id}"]`) as T;
function check(el: HTMLInputElement): void {
  el.click();
  flushSync();
}

beforeEach(async () => {
  vaults.selectedID = 'v1';
  target = document.createElement('div');
  document.body.appendChild(target);
  cmp = mount(BookSettingsPage, { target });
  await settle();
  btn('Federação').click();
  // The tab is a chunk of its own: wait for it, not for a number of ticks.
  await vi.waitFor(() => { if (!target.querySelector('#vs-panel-federation h3')) throw new Error('the tab is not there yet'); }, { timeout: 8000 });
  await settle();
});
afterEach(async () => {
  if (cmp) unmount(cmp);
  cmp = null;
  target.remove();
  await federation.openVault(null);
  await vaultMembers.openVault(null);
  vaults.selectedID = null;
});

describe('federations panel', () => {
  it('shows a mirror row with lag, pending deletes and the erasure warning (pt-BR)', () => {
    const row = q<HTMLElement>('federation-row');
    expect(row.textContent).toContain('Espelho somente leitura');
    expect(row.textContent).toContain('Atraso do espelho: 5 alterações (confirmou 95 de 100)');
    expect(row.textContent).toContain('Exclusões pendentes: 1');
    expect(q<HTMLElement>('erasure-lagging').textContent).toMatch(/LGPD/);
  });

  it('a federation invite starts with no link type and sends nothing until one is chosen', async () => {
    btn('+ Novo convite de federação').click();
    flushSync();
    const form = target.querySelector<HTMLFormElement>('form.create-form')!;
    expect([...form.querySelectorAll<HTMLInputElement>('input[name="fed-mode"]')].some((r) => r.checked)).toBe(false);
    form.requestSubmit();
    await settle();
    expect(api.createFederationInvite).not.toHaveBeenCalled();
    check(form.querySelector<HTMLInputElement>('input[value="replica"]')!);
    form.requestSubmit();
    await settle();
    expect(vi.mocked(api.createFederationInvite).mock.calls.at(-1)![1]).not.toHaveProperty('mode');
  });

  it('mirror invite with publish: consent required, index off by default, payload', async () => {
    btn('+ Novo convite de federação').click();
    flushSync();
    check(q('fed-mode-mirror'));
    check(q('fed-publish-allow'));
    expect(q('fed-publish-index').checked).toBe(false);
    expect(q<HTMLElement>('fed-publish-consent-text').textContent).toMatch(/qualquer pessoa na internet/);
    // Without consent: refused, nothing sent.
    target.querySelector<HTMLFormElement>('form.create-form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle();
    expect(api.createFederationInvite).not.toHaveBeenCalled();
    expect(target.textContent).toContain('Confirme que entende que as notas ficarão públicas.');
    check(q('fed-publish-consent'));
    target.querySelector<HTMLFormElement>('form.create-form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle();
    expect(api.createFederationInvite).toHaveBeenCalledWith('v1', expect.objectContaining({ mode: 'mirror', publish: { allowed: true, scope: 'flagged', index: false } }));
  });

  describe('a link paused because the book changed organization', () => {
    const link = (over: object) => ({ id: 'f2', vault_id: 'v1', role: 'home' as const, peer_url: 'https://peer.example', status: 'active' as const, last_acked_seq: 3, created_at: '2026-11-01T00:00:00Z', paused: true, ...over });
    const show = async (...rows: object[]) => {
      vi.mocked(api.listFederations).mockResolvedValue(rows as never);
      vi.mocked(api.listFederatedMembers).mockResolvedValue(['bia@https://peer.example', 'caio@https://other.example'].map((member_key) => ({ member_key, role_id: 'r1', role_name: 'Leitor', joined_at: '' })));
      await federation.refresh();
      await settle();
    };
    const resumeBtn = () => btn('Retomar…');

    it('says so, lists the people of the other server and that the old limits are gone, and resumes on the answer', async () => {
      await show(link({ pause_reason: 'org_changed' }));
      expect(q<HTMLElement>('federation-row').textContent).toContain('este livro mudou de organização');
      resumeBtn().click();
      await settle();
      const ask = q<HTMLElement>('fed-resume');
      expect(ask.contains(document.activeElement)).toBe(true);
      expect(ask.textContent).toContain('não valem mais');
      expect([...ask.querySelectorAll('li')].map((l) => l.textContent)).toEqual(['bia@https://peer.example Leitor']);
      expect(resume).not.toHaveBeenCalled();
      resume.mockResolvedValueOnce({ ...link({}), paused: false });
      btn('Retomar').click();
      await settle();
      expect(resume).toHaveBeenCalledWith('v1', 'f2');
      expect(q('fed-resume')).toBeNull();
      expect(resumeBtn()).toBeUndefined();
      expect(q<HTMLElement>('federation-row').textContent).not.toContain('Pausado');
      expect(document.activeElement).toBe(q('federation-row'));
    });

    it('any other pause has no button', async () => {
      await show(link({}), link({ id: 'f3', pause_reason: 'admin' }));
      expect(resumeBtn()).toBeUndefined();
      expect(target.textContent).toContain('Pausado');
    });

    it('428: the password again, then the same request once more; a second 428 is an error', async () => {
      const again = new ApiError(428, { error: 'step_up_required' });
      for (const ends of ['done', 'refused'] as const) {
        resume.mockReset();
        stepUp.mockClear();
        await show(link({ pause_reason: 'org_changed' }));
        resumeBtn().click();
        await settle();
        resume.mockRejectedValueOnce(again);
        btn('Retomar').click();
        await settle();
        const pw = q<HTMLElement>('step-up').querySelector<HTMLInputElement>('input[type=password]')!;
        expect(document.activeElement).toBe(pw);
        expect(resume).toHaveBeenCalledTimes(1);
        pw.value = 'segredo';
        pw.dispatchEvent(new Event('input', { bubbles: true }));
        flushSync();
        if (ends === 'done') resume.mockResolvedValueOnce({ ...link({}), paused: false });
        else resume.mockRejectedValueOnce(again);
        pw.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        await settle();
        expect(stepUp).toHaveBeenCalledWith('v1', { password: 'segredo' });
        expect(resume).toHaveBeenCalledTimes(2);
        expect([q('step-up'), q('fed-resume')]).toEqual([null, null]);
        expect(target.querySelector('[role=alert]')?.textContent ?? '').toBe(ends === 'refused' ? 'Confirme sua senha para continuar.' : '');
      }
    });

    it('409: says it no longer waits, and reads the list again', async () => {
      await show(link({ pause_reason: 'org_changed' }));
      resumeBtn().click();
      await settle();
      resume.mockRejectedValueOnce(new ApiError(409, { error: 'conflict' }));
      vi.mocked(api.listFederations).mockResolvedValue([link({})] as never);
      btn('Retomar').click();
      await settle();
      expect(target.textContent).toContain('não espera mais por você');
      expect(resumeBtn()).toBeUndefined();
    });
  });
});
