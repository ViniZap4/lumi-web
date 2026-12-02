// @vitest-environment jsdom
//
// Book settings → IA (SPEC-AI §4.1): every member sees the policy in
// force; the choices are disabled without vault.manage; a book admin's
// choice is PUT.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';

const h = vi.hoisted(() => ({ client: null as any }));
vi.mock('../../lib/books.svelte.ts', () => ({ books: { clientForVault: () => h.client } }));

import AITab from './AITab.svelte';
import { vaults } from '../../lib/vaults.svelte.ts';
import { FakeAIApi } from '../../test/fake-ai-api.ts';

const P = '/api/vaults/v1/ai-policy';
let api: FakeAIApi;
let target: HTMLElement;
let cmp: Record<string, any> | null = null;

async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) {
    await Promise.resolve();
    await tick();
    await new Promise((r) => setTimeout(r, 0));
  }
  flushSync();
}
async function render(canManageVault: boolean): Promise<void> {
  cmp = mount(AITab, { target, props: { s: { canManageVault } as any } });
  await settle();
}
const radios = () => [...target.querySelectorAll<HTMLInputElement>('input[name="ai-policy"]')];

beforeEach(() => {
  vaults.selectedID = 'v1';
  api = new FakeAIApi()
    .on(`GET ${P}`, { status: 200, body: { policy: 'read', effective: 'read', shared: true, set_by_username: 'ana', set_at: '2026-12-01T10:00:00Z' } })
    .on(`PUT ${P}`, (req) => ({ status: 200, body: { policy: req.body.policy, effective: req.body.policy, shared: true, set_by_username: 'bia' } }));
  h.client = api.client;
  target = document.createElement('div');
  document.body.appendChild(target);
});
afterEach(() => {
  if (cmp) unmount(cmp);
  cmp = null;
  target.remove();
});

describe('AITab', () => {
  it('a member without vault.manage sees the policy but cannot change it', async () => {
    await render(false);
    expect(target.querySelector('[data-testid="ai-policy-effective"]')!.textContent).toContain('Somente leitura');
    expect(target.querySelector('[data-testid="ai-policy-effective"]')!.textContent).toContain('ana');
    expect((target.querySelector('fieldset') as HTMLFieldSetElement).disabled).toBe(true);
    expect(target.querySelector('[data-testid="ai-policy-readonly"]')).not.toBeNull();
    expect(radios().find((r) => r.checked)?.value).toBe('read');
  });

  it('a book admin changes it (PUT)', async () => {
    await render(true);
    expect((target.querySelector('fieldset') as HTMLFieldSetElement).disabled).toBe(false);
    radios().find((r) => r.value === 'off')!.click();
    await settle();
    expect(api.calls(`PUT ${P}`).map((r) => r.body)).toEqual([{ policy: 'off' }]);
    expect(target.querySelector('[data-testid="ai-policy-effective"]')!.textContent).toContain('Desligada');
  });
});
