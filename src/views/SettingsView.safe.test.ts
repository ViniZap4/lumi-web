// @vitest-environment jsdom
//
// Settings → IA: keys never revoke what nobody chose. The requests that left
// are counted; only the network is stubbed.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import SettingsView from './SettingsView.svelte';
import { accounts } from '../lib/accounts.svelte.ts';
import { uiState } from '../lib/uistate.svelte.ts';

const S = 'https://lumi.work.com';
let target: HTMLElement;
let cmp: Record<string, unknown>;
let sent: string[];
let hold: Promise<void> | null;
const json = (status: number, body: unknown) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const token = (id: string) => ({ id, prefix: 'lpk_' + id, name: 'Agente ' + id, runtime: 'mcp', provider: 'anthropic', books: '*', scope: ['read'], origin: 'ai:mcp', created_at: '', expires_at: '2027-03-01T00:00:00Z', last_used_at: null, revoked_at: null as string | null, active: true });
const consent = (id: string) => ({ id, provider: 'anthropic', vault_id: null, scope: 'always', created_at: '', updated_at: '' });
let tokens: ReturnType<typeof token>[];
let consents: ReturnType<typeof consent>[];

async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) {
    await tick();
    await new Promise((r) => setTimeout(r, 0));
  }
  flushSync();
}
const at = () => document.activeElement as HTMLElement;
const q = (sel: string) => target.querySelector<HTMLElement>(sel);
const btn = (text: string, within = '[data-testid="ai-settings"]') => [...q(within)!.querySelectorAll('button')].find((b) => b.textContent!.trim() === text)!;
const deletes = (path = '') => sent.filter((s) => s.startsWith('DELETE') && s.includes(path));
/** Enter as a browser does it: the key, then the press of a focused button. */
async function enter(repeat = false): Promise<void> {
  const el = at();
  const e = new KeyboardEvent('keydown', { key: 'Enter', repeat, bubbles: true, cancelable: true });
  el.dispatchEvent(e);
  if (!e.defaultPrevented && el instanceof HTMLButtonElement && !el.disabled) el.click();
  await settle();
}

beforeEach(async () => {
  for (const a of [...accounts.list]) await accounts.forget(a.key);
  tokens = [token('t1'), token('t2')];
  consents = [consent('c1'), consent('c2')];
  sent = [];
  hold = null;
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const path = String(url).replace(S, '');
    const method = init.method ?? 'GET';
    sent.push(`${method} ${path}`);
    if (method === 'DELETE') {
      await hold;
      const id = path.split('/').pop()!;
      if (path.includes('agent-tokens')) tokens = tokens.map((t) => (t.id === id ? { ...t, active: false, revoked_at: '2026-12-23T00:00:00Z' } : t));
      else consents = path.endsWith('/consents') ? [] : consents.filter((c) => c.id !== id);
      return json(200, { erased: 2 });
    }
    if (method === 'POST' && path === '/api/agent-tokens') return json(201, { token: 'lpk_ONCE', agent_token: token('t3') });
    if (path === '/api/agent-tokens') return json(200, { agent_tokens: tokens });
    if (path.startsWith('/api/ai/consents')) return json(200, { ai_consents: consents });
    return json(404, { error: 'not_found' });
  });
  await accounts.add({ server_url: S, username: 'ana', user_id: 'u1', display_name: 'Ana', added_at: '2026-01-01T00:00:00Z', expires_at: null, remember: false }, 'tk');
  target = document.body.appendChild(document.createElement('div'));
  uiState.settings = 'ai';
  cmp = mount(SettingsView, { target });
  await vi.waitFor(async () => {
    await settle();
    expect(q('[data-testid="ai-tokens"]')).not.toBeNull();
  }, { timeout: 20_000 });
}, 30_000);
afterEach(async () => {
  void unmount(cmp);
  target.remove();
  uiState.closeSettings();
  for (const a of [...accounts.list]) await accounts.forget(a.key);
  vi.unstubAllGlobals();
});

describe('C-97', () => {
  it.each([['Apagar tudo', '[data-testid="ai-settings"]'], ['Revogar', '[data-testid="ai-tokens"]']])('Enter six times on "%s": nothing is deleted, the focus stays there', async (label, within) => {
    btn(label, within).focus();
    for (let i = 0; i < 6; i++) {
      await enter();
      expect(at()).not.toBe(document.body);
      if (i === 0) expect(at().textContent!.trim()).toBe('Cancelar');
    }
    expect(deletes()).toEqual([]);
  });

  it.each([['Apagar tudo', '[data-testid="ai-settings"]'], ['Revogar', '[data-testid="ai-tokens"]']])('Enter held on "%s": the question, and that is all', async (label, within) => {
    btn(label, within).focus();
    await enter();
    for (let i = 0; i < 20; i++) await enter(true);
    expect(at().textContent!.trim()).toBe('Cancelar');
    expect(deletes()).toEqual([]);
  });

  it.each([['Apagar tudo', '[data-testid="ai-settings"] .actions'], ['Revogar', '[data-testid="ai-tokens"] li']])('C-100: in the question of "%s" the way out is the first button', async (label, within) => {
    btn(label, within.includes('tokens') ? '[data-testid="ai-tokens"]' : undefined).click();
    await settle();
    const no = at();
    expect(no.textContent!.trim()).toBe('Cancelar');
    const all = [...no.closest('.actions, .row-ctl')!.querySelectorAll('button')].map((b) => b.textContent!.trim()).filter((t) => t !== 'Exportar' && !t.startsWith('Exportar'));
    expect(all[0]).toBe('Cancelar');
    expect(all).toHaveLength(2);
  });

  it('a double click on the answer sends one DELETE; the focus stays in the row, where Enter does nothing', async () => {
    let go = () => {};
    hold = new Promise((r) => (go = r));
    btn('Revogar', '[data-testid="ai-tokens"]').click();
    await settle();
    const yes = btn('Revogar agora', '[data-testid="ai-tokens"]') ?? q('[data-testid="ai-tokens"] .danger');
    yes.focus();
    yes.click();
    yes.click();
    await settle();
    yes.click();
    go();
    await settle();
    expect(deletes()).toEqual(['DELETE /api/agent-tokens/t1']);
    expect(at().closest('li')?.textContent).toContain('Agente t1');
    for (let i = 0; i < 6; i++) await enter();
    expect(deletes()).toHaveLength(1);
  });

  it('a consent: no question, but one press at a time; the next Enter is not for the next one', async () => {
    let go = () => {};
    hold = new Promise((r) => (go = r));
    const b = btn('Revogar', '[data-testid="ai-consents"]');
    b.focus();
    b.click();
    b.click();
    go();
    await settle();
    expect(deletes()).toHaveLength(1);
    expect(at().closest('[data-testid="ai-consents"]')).not.toBeNull();
    await enter();
    await enter(true);
    expect(deletes()).toHaveLength(1);
  });

  it('"Criar token": the focus on "Copiar", one POST', async () => {
    const all = [...target.querySelectorAll<HTMLInputElement>('input[name="ai-books"]')][0]!;
    all.click();
    await settle();
    const b = btn('Criar token');
    b.focus();
    b.click();
    b.click();
    await settle();
    expect(sent.filter((s) => s === 'POST /api/agent-tokens')).toHaveLength(1);
    expect(at().textContent!.trim()).toBe('Copiar');
  });
});
