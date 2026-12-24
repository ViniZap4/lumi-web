// @vitest-environment jsdom
//
// Settings → Conta → Segundo fator: hidden on a 404 (old servers), TOTP
// enrolment with the grouped seed and the 6-digit confirm, recovery codes
// shown once, the 428 step-up retry, and remove with an inline confirm.

import { describe, it, expect, afterEach, vi } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';
import MfaAccount from './MfaAccount.svelte';
import { ApiError } from '../../../lib/types.ts';
import type { MfaClient } from '../../../lib/mfa/api.ts';
import { groupSecret, safeOtpauth, cleanCode } from '../../../lib/mfa/api.ts';
import { ANSWER_MS } from '../../../lib/api.ts';

type Handler = (body: any) => { status: number; body?: any };
class FakeMfa implements MfaClient {
  calls: { method: string; path: string; body: any }[] = [];
  routes = new Map<string, Handler>();
  on(key: string, h: Handler | { status: number; body?: any }): this {
    this.routes.set(key, typeof h === 'function' ? h : () => h);
    return this;
  }
  async request<T>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
    const method = opts.method ?? 'GET';
    this.calls.push({ method, path, body: opts.body });
    const h = this.routes.get(`${method} ${path}`);
    if (!h) throw new ApiError(404, { error: 'not_found' } as any);
    const r = h(opts.body);
    if (r.status >= 400) throw new ApiError(r.status, r.body);
    return r.body as T;
  }
}

const NONE = { factors: [], recovery_remaining: 0, required: false, policy: 'optional', enrolment_available: true };
const ONE = {
  factors: [{ id: 'f1', kind: 'totp', name: '', created_at: '2026-12-01T10:00:00Z', last_used_at: null }],
  recovery_remaining: 10, required: false, policy: 'optional', enrolment_available: true,
};
const CODES = ['abcde-fghij', 'klmno-pqrst'];

let target: HTMLElement;
let cmp: Record<string, any> | null = null;
const q = (id: string) => target.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const btn = (text: string) => [...target.querySelectorAll('button')].find((b) => b.textContent?.trim() === text) as HTMLButtonElement;
async function settle(): Promise<void> {
  for (let i = 0; i < 8; i++) {
    await Promise.resolve();
    await tick();
    await new Promise((r) => setTimeout(r, 0));
  }
  flushSync();
}
async function start(api: FakeMfa, extra: Record<string, unknown> = {}): Promise<void> {
  target = document.createElement('div');
  document.body.appendChild(target);
  cmp = mount(MfaAccount, { target, props: { client: api, copy: async () => {}, ...extra } });
  await settle();
}
function type(el: HTMLInputElement, v: string): void {
  el.value = v;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
}
afterEach(() => {
  if (cmp) unmount(cmp);
  cmp = null;
  target?.remove();
});

describe('MfaAccount', () => {
  it('renders nothing when the server has no MFA routes (404)', async () => {
    await start(new FakeMfa());
    expect(q('mfa-account')).toBeNull();
    expect(target.textContent?.trim()).toBe('');
  });

  it('enrols TOTP: grouped seed, otpauth link, 6-digit confirm, codes once', async () => {
    let state: any = NONE;
    const api = new FakeMfa()
      .on('GET /api/auth/mfa', () => ({ status: 200, body: state }))
      .on('POST /api/auth/mfa/totp', { status: 201, body: { id: 'f1', secret: 'JBSWY3DPEHPK3PXPABCD', otpauth_uri: 'otpauth://totp/lumi:ana?secret=JBSWY3DPEHPK3PXPABCD' } })
      .on('POST /api/auth/mfa/totp/f1/confirm', (b) => {
        if (b.code !== '123456') return { status: 401, body: { error: 'invalid_code' } };
        state = ONE;
        return { status: 200, body: { id: 'f1', recovery_codes: CODES } };
      });
    await start(api);
    expect(q('mfa-status')!.textContent).toContain('Desligado');
    q('mfa-enrol-start')!.click();
    await settle();
    expect(q('mfa-secret')!.textContent).toBe('JBSW Y3DP EHPK 3PXP ABCD');
    expect(q('mfa-otpauth')!.getAttribute('href')).toMatch(/^otpauth:\/\/totp\//);
    const input = q('mfa-enrol')!.querySelector('input')!;
    expect(document.activeElement).toBe(input);

    type(input, '000 000');
    q('mfa-enrol')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle();
    expect(q('mfa-error')!.textContent).toContain('Código inválido');
    expect(q('mfa-codes')).toBeNull();

    type(q('mfa-enrol')!.querySelector('input')!, '123 456');
    q('mfa-enrol')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle();
    expect(api.calls.at(-2)).toMatchObject({ method: 'POST', path: '/api/auth/mfa/totp/f1/confirm', body: { code: '123456' } });
    expect(q('mfa-enrol')).toBeNull();
    expect(q('mfa-codes')!.textContent).toContain('abcde-fghij');
    expect(q('mfa-status')!.textContent).toContain('Ativado');
    expect(q('mfa-recovery-left')!.textContent).toContain('10 códigos');

    btn('Já guardei').click();
    await settle();
    expect(q('mfa-codes')).toBeNull();
    expect(target.textContent).not.toContain('abcde-fghij');
  });

  it('regenerate answers 428: step-up form, then retries once', async () => {
    let marked = false;
    const api = new FakeMfa()
      .on('GET /api/auth/mfa', { status: 200, body: ONE })
      .on('POST /api/auth/mfa/recovery-codes', () => (marked ? { status: 200, body: { recovery_codes: CODES } } : { status: 428, body: { error: 'step_up_required' } }))
      .on('POST /api/auth/step-up', (b) => {
        if (b.password !== 'pw') return { status: 401, body: { error: 'invalid_credentials' } };
        marked = true;
        return { status: 200, body: { expires_at: '' } };
      });
    await start(api);
    btn('Gerar novos códigos').click();
    await settle();
    const form = q('step-up')!;
    expect(form).toBeTruthy();
    type(form.querySelector('input[type="password"]')!, 'pw');
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle();
    expect(q('step-up')).toBeNull();
    expect(api.calls.filter((c) => c.path === '/api/auth/mfa/recovery-codes')).toHaveLength(2);
    expect(q('mfa-codes')!.textContent).toContain('klmno-pqrst');
  });

  it('removes a factor after an inline confirm (Escape keeps it)', async () => {
    let state: any = ONE;
    const api = new FakeMfa()
      .on('GET /api/auth/mfa', () => ({ status: 200, body: state }))
      .on('DELETE /api/auth/mfa/factors/f1', () => {
        state = NONE;
        return { status: 204 };
      });
    await start(api);
    btn('Remover').click();
    flushSync();
    const confirm = q('mfa-remove-confirm')!;
    confirm.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    flushSync();
    expect(q('mfa-remove-confirm')).toBeNull();
    expect(api.calls.some((c) => c.method === 'DELETE')).toBe(false);

    btn('Remover').click();
    flushSync();
    q('mfa-remove-confirm')!.querySelector<HTMLButtonElement>('button.danger')!.click();
    await settle();
    expect(api.calls.some((c) => c.method === 'DELETE' && c.path === '/api/auth/mfa/factors/f1')).toBe(true);
    expect(q('mfa-status')!.textContent).toContain('Desligado');
    expect(q('mfa-notice')!.textContent).toBe('Fator removido.');
  });

  it('a removal without an answer closes the question after the limit, says so and reads the list again', async () => {
    const api = new FakeMfa().on('GET /api/auth/mfa', { status: 200, body: ONE });
    await start(api);
    const real = api.request.bind(api);
    api.request = ((path: string, o: { method?: string; signal?: AbortSignal } = {}) =>
      o.method === 'DELETE' ? new Promise((_, no) => o.signal!.addEventListener('abort', () => no(new Error('aborted')))) : real(path, o)) as never;
    btn('Remover').click();
    await settle();
    const reads = api.calls.length;
    vi.useFakeTimers();
    try {
      q('mfa-remove-confirm')!.querySelector<HTMLButtonElement>('button.danger')!.click();
      await vi.advanceTimersByTimeAsync(ANSWER_MS);
    } finally {
      vi.useRealTimers();
    }
    await settle();
    expect(q('mfa-remove-confirm')).toBeNull();
    expect(q('mfa-error')!.textContent).toContain('Sem resposta do servidor. Confira a lista antes de repetir.');
    expect(api.calls.slice(reads).map((c) => c.method)).toEqual(['GET']);
  });

  it('refuses removing the last factor under a requiring policy', async () => {
    const api = new FakeMfa()
      .on('GET /api/auth/mfa', { status: 200, body: { ...ONE, required: true } })
      .on('DELETE /api/auth/mfa/factors/f1', { status: 409, body: { error: 'mfa_required_by_policy' } });
    await start(api);
    expect(q('mfa-required')).toBeTruthy();
    btn('Remover').click();
    flushSync();
    q('mfa-remove-confirm')!.querySelector<HTMLButtonElement>('button.danger')!.click();
    await settle();
    expect(q('mfa-error')!.textContent).toContain('não dá para remover o último');
  });

  it('an enrolment-only session says so, and unlocks after confirm', async () => {
    let state: any = { ...NONE, required: true, restricted: 'mfa_enrolment' };
    let unlocked = 0;
    const api = new FakeMfa()
      .on('GET /api/auth/mfa', () => ({ status: 200, body: state }))
      .on('POST /api/auth/mfa/totp', { status: 201, body: { id: 'f9', secret: 'AAAABBBB', otpauth_uri: 'javascript:alert(1)' } })
      .on('POST /api/auth/mfa/totp/f9/confirm', () => {
        state = { ...ONE, required: true };
        return { status: 200, body: { id: 'f9', recovery_codes: CODES } };
      });
    await start(api, { onunlocked: () => unlocked++ });
    expect(q('mfa-restricted')!.textContent).toContain('só serve para configurar');
    q('mfa-enrol-start')!.click();
    await settle();
    expect(q('mfa-otpauth')).toBeNull(); // only otpauth://totp/ links render
    type(q('mfa-enrol')!.querySelector('input')!, '654321');
    q('mfa-enrol')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle();
    expect(unlocked).toBe(1);
    expect(q('mfa-restricted')).toBeNull();
    expect(q('mfa-notice')!.textContent).toContain('liberada');
  });

  it('says when the server cannot enrol (no secret key)', async () => {
    await start(new FakeMfa().on('GET /api/auth/mfa', { status: 200, body: { ...NONE, enrolment_available: false } }));
    expect(q('mfa-enrol-start')).toBeNull();
    expect(q('mfa-unavailable')).toBeTruthy();
  });
});

describe('mfa helpers', () => {
  it('groups, cleans and filters', () => {
    expect(groupSecret('ABCDEFGHIJ')).toBe('ABCD EFGH IJ');
    expect(cleanCode(' 12 34-56 7')).toBe('123456');
    expect(safeOtpauth('otpauth://hotp/x')).toBeNull();
    expect(safeOtpauth('OTPAUTH://TOTP/x')).toBe('OTPAUTH://TOTP/x');
  });
});

describe('openIfRestricted', () => {
  it('opens Conta only for an enrolment-only session; 404 does nothing', async () => {
    const { openIfRestricted } = await import('../../../lib/mfa/api.ts');
    const { uiState } = await import('../../../lib/uistate.svelte.ts');
    uiState.closeSettings();
    expect(await openIfRestricted('k', new FakeMfa())).toBe(false);
    expect(uiState.settings).toBeNull();
    expect(await openIfRestricted('k', new FakeMfa().on('GET /api/auth/mfa', { status: 200, body: { ...NONE, restricted: 'mfa_enrolment' } }))).toBe(true);
    expect(uiState.settings).toBe('accounts');
    uiState.closeSettings();
  });
});
