// Book settings → IA (SPEC-AI §4.1): members read the policy; only
// vault.manage changes it; null resets to the default; the banner state
// follows the saved policy.

import { describe, it, expect, beforeEach } from 'vitest';
import { PolicyForm } from './policy-form.svelte.ts';
import { aiShell } from '../ai-shell.svelte.ts';
import { FakeAIApi } from '../../test/fake-ai-api.ts';

const P = '/api/vaults/v1/ai-policy';
let api: FakeAIApi;

beforeEach(() => {
  aiShell.reset();
  api = new FakeAIApi()
    .on(`GET ${P}`, { status: 200, body: { policy: null, effective: 'off', shared: true } })
    .on(`PUT ${P}`, (req) => ({
      status: 200,
      body: { policy: req.body.policy, effective: req.body.policy ?? 'off', shared: true, set_by_username: 'ana' },
    }));
});

describe('PolicyForm', () => {
  it('loads the view; a shared book defaults to off', async () => {
    const f = new PolicyForm('v1', api.client, () => false);
    await f.load();
    expect(f.choice).toBe('default');
    expect(f.view?.effective).toBe('off');
  });

  it('without vault.manage nothing is sent', async () => {
    const f = new PolicyForm('v1', api.client, () => false);
    await f.load();
    expect(await f.set('allowed')).toBe(false);
    expect(api.calls(`PUT ${P}`)).toHaveLength(0);
  });

  it('a book admin sets read, then back to the default (null)', async () => {
    const f = new PolicyForm('v1', api.client, () => true);
    await f.load();
    expect(await f.set('read')).toBe(true);
    expect(api.calls(`PUT ${P}`)[0].body).toEqual({ policy: 'read' });
    expect(f.choice).toBe('read');
    // the member banner follows at once
    expect(aiShell.banner('v1')).toBe('A IA está ativada neste livro por ana (leitura).');
    expect(await f.set('default')).toBe(true);
    expect(api.calls(`PUT ${P}`)[1].body).toEqual({ policy: null });
    expect(aiShell.banner('v1')).toBeNull();
  });

  it('a server 403 keeps the old policy and explains why', async () => {
    api.on(`PUT ${P}`, { status: 403, body: { error: 'capability_missing', capability: 'vault.manage' } });
    const f = new PolicyForm('v1', api.client, () => true);
    await f.load();
    expect(await f.set('allowed')).toBe(false);
    expect(f.choice).toBe('default');
    expect(f.error).toMatch(/vault\.manage/);
  });

  it('servers without the AI layer show a calm notice', async () => {
    const f = new PolicyForm('v1', new FakeAIApi().client, () => true);
    await f.load();
    expect(f.unavailable).toBe(true);
    expect(f.error).toBeNull();
  });
});
