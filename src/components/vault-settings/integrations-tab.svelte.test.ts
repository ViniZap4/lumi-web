// @vitest-environment jsdom
//
// Configurações do livro → Integrações (docs/SPEC-EVENTS.md §11) against
// a mock API: the list (masked URL, status and reason, last delivery),
// create with step-up and the secret shown once, rotate, pause/resume,
// delete, the test ping (429 calm), deliveries and dead letters with
// redeliver/redrive, the event-log toggle, and the refusals (webhooks
// off, mirror, agent token, no LUMI_SECRET_KEY, unverified receiver).

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';

const h = vi.hoisted(() => ({ client: null as any }));
vi.mock('../../lib/books.svelte.ts', () => ({ books: { clientForVault: () => h.client } }));

import IntegrationsTab from './IntegrationsTab.svelte';
import { ANSWER_MS } from '../../lib/api.ts';
import { vaults } from '../../lib/vaults.svelte.ts';
import { FakeAIApi } from '../../test/fake-ai-api.ts';

const B = '/api/vaults/v1';
const L = `${B}/webhooks`;
const ID = '0b6f5c1e-1111-4222-8333-444455556666';
const SECRET = 'whsec_' + 'S'.repeat(43);
const SECRET2 = 'whsec_' + 'R'.repeat(43);
const FULL_URL = 'https://hooks.example.com/services/T0K3N/abc?key=zzz';

function hook(over: Record<string, unknown> = {}) {
  return {
    id: ID, owner_id: 'u1', host: 'hooks.example.com', url_masked: 'https://hooks.example.com/services/…?…',
    types: ['note.*', 'issue.changed'], filter: {}, scope: 'ids', ordered: false, status: 'active', sub_seq: 4,
    last_success_at: '2026-12-18T10:00:00Z', rotating: false, created_at: '2026-12-17T10:00:00Z',
    pending: 1, dead: 2, success_rate_24h: 0.5, ...over,
  };
}

let api: FakeAIApi;
let target: HTMLElement;
let cmp: Record<string, any> | null = null;
let copied: string[];

async function settle(): Promise<void> {
  for (let i = 0; i < 8; i++) {
    await Promise.resolve();
    await tick();
    await new Promise((r) => setTimeout(r, 0));
  }
  flushSync();
}
async function render(): Promise<void> {
  cmp = mount(IntegrationsTab, { target, props: { s: {} as any, copy: async (t: string) => void copied.push(t) } });
  await settle();
}
const q = <T extends HTMLElement = HTMLElement>(sel: string) => target.querySelector<T>(sel);
const btn = (label: string, root: ParentNode = target) =>
  [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === label)!;
async function click(b: HTMLElement): Promise<void> {
  b.click();
  await settle();
}
function key(el: Element, k: string): KeyboardEvent {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
  el.dispatchEvent(e);
  flushSync();
  return e;
}
async function fillCreate(url: string, prefix = ''): Promise<void> {
  if (!q('[data-testid="webhook-form"]')) await click(q('[data-testid="webhook-add"]')!);
  const u = q<HTMLInputElement>('[data-testid="webhook-url"]')!;
  u.value = url;
  u.dispatchEvent(new Event('input', { bubbles: true }));
  const p = q<HTMLInputElement>('[data-testid="webhook-prefix"]')!;
  p.value = prefix;
  p.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
}
async function submitCreate(): Promise<void> {
  q<HTMLFormElement>('[data-testid="webhook-form"]')!.requestSubmit();
  await settle();
}

beforeEach(() => {
  vaults.selectedID = 'v1';
  copied = [];
  api = new FakeAIApi()
    .on(`GET ${L}`, { status: 200, body: { items: [hook()] } })
    .on(`GET ${B}/event-log`, { status: 200, body: { log: false, enabled: true, head: 0, floor: 0 } });
  h.client = api.client;
  target = document.createElement('div');
  document.body.appendChild(target);
});
afterEach(() => {
  if (cmp) unmount(cmp);
  cmp = null;
  target.remove();
});

describe('IntegrationsTab: list', () => {
  it('shows the masked URL, status, disabled reason and last delivery, never a full URL', async () => {
    api.on(`GET ${L}`, { status: 200, body: { items: [hook(), hook({ id: 'b2', status: 'disabled', disabled_reason: 'failing', last_success_at: undefined })] } });
    await render();
    const rows = target.querySelectorAll('[data-testid="webhook-row"]');
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('https://hooks.example.com/services/…?…');
    expect(rows[0].textContent).toContain('ativa');
    expect(rows[0].textContent).toContain('Notas, Issues');
    expect(rows[0].textContent).toContain('última entrega');
    expect(rows[0].textContent).toContain('2 falharam');
    expect(rows[1].textContent).toContain('desativada');
    expect(rows[1].querySelector('[data-testid="webhook-reason"]')!.textContent).toContain('as entregas falharam por 5 dias');
    expect(rows[1].textContent).toContain('nenhuma entrega ainda');
    expect(target.textContent).not.toContain('T0K3N');
  });

  it('an empty book is a quiet line and the add button', async () => {
    api.on(`GET ${L}`, { status: 200, body: { items: [] } });
    await render();
    expect(q('[data-testid="integrations-empty"]')!.textContent).toContain('Nenhuma integração');
    expect(q('[data-testid="webhook-add"]')).not.toBeNull();
  });
});

describe('IntegrationsTab: refusals are calm states', () => {
  const cases: Array<[string, number, string, string]> = [
    ['webhooks off on the server', 404, 'not_found', 'off'],
    ['a mirror', 403, 'mirror_read_only', 'mirror'],
    ['an agent (lpk_) session', 403, 'agent_forbidden', 'agent'],
    ['someone else’s personal book', 403, 'personal_book', 'personal'],
    ['no capability', 403, 'forbidden', 'forbidden'],
  ];
  for (const [name, status, code, reason] of cases) {
    it(name, async () => {
      api.on(`GET ${L}`, { status, body: { error: code } });
      await render();
      expect(q('[data-testid="integrations-blocked"]')!.getAttribute('data-reason')).toBe(reason);
      expect(q('[data-testid="webhook-add"]')).toBeNull();
      expect(q('[data-testid="integrations-error"]')).toBeNull();
    });
  }

  it('webhooks off still shows the event-log toggle', async () => {
    api.on(`GET ${L}`, { status: 404, body: { error: 'not_found' } });
    await render();
    expect(q('[data-testid="event-log-toggle"]')).not.toBeNull();
  });
});

describe('IntegrationsTab: create and the secret shown once', () => {
  it('asks a step-up, retries, shows the secret once with copy, and forgets it on "Já guardei"', async () => {
    let n = 0;
    api
      .on(`POST ${L}`, () => (++n === 1
        ? { status: 428, body: { error: 'step_up_required' } }
        : { status: 201, body: { subscription: hook(), secret: SECRET } }))
      .on('POST /api/auth/step-up', { status: 200, body: { expires_at: '2026-12-18T22:05:00Z' } });
    await render();
    await fillCreate(FULL_URL, '/Projetos');
    expect(q('[data-testid="webhook-responsibility"]')!.textContent).toContain('responsabilidade de quem recebe');
    await submitCreate();
    // 428 → the password inline
    const form = q<HTMLFormElement>('[data-testid="step-up"]')!;
    const pw = form.querySelector<HTMLInputElement>('input[type="password"]')!;
    pw.value = 'senha-forte';
    pw.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    form.requestSubmit();
    await settle();
    const posts = api.calls(`POST ${L}`);
    expect(posts).toHaveLength(2);
    expect(posts[1].body).toEqual({ url: FULL_URL, types: ['note.*', 'issue.changed'], scope: 'ids', filter: { prefix: 'Projetos/' } });
    expect(api.calls('POST /api/auth/step-up')[0].body).toEqual({ password: 'senha-forte' });
    // shown once, with copy and the warning
    expect(q('[data-testid="webhook-secret-value"]')!.textContent).toBe(SECRET);
    expect(q('[data-testid="webhook-secret"]')!.textContent).toContain('você não verá este segredo de novo');
    expect(q('[data-testid="webhook-form"]')).toBeNull();
    await click(btn('Copiar', q('[data-testid="webhook-secret"]')!));
    expect(copied).toEqual([SECRET]);
    // a stray Escape in the box does not reach the modal
    const esc = key(q('[data-testid="webhook-secret-value"]')!, 'Escape');
    expect(esc.defaultPrevented).toBe(true);
    expect(q('[data-testid="webhook-secret"]')).not.toBeNull();
    // dismissed: gone from the DOM, and no read can bring it back
    await click(q('[data-testid="webhook-secret-done"]')!);
    expect(q('[data-testid="webhook-secret"]')).toBeNull();
    expect(target.innerHTML).not.toContain(SECRET);
    expect(JSON.stringify(api.seen.filter((r) => r.method === 'GET'))).not.toContain('secret');
    expect(document.activeElement?.getAttribute('data-id')).toBe(ID);
  });

  it('the secret never survives the tab', async () => {
    api.on(`POST ${L}`, { status: 201, body: { subscription: hook(), secret: SECRET } });
    await render();
    await fillCreate('https://hooks.example.com/in');
    await submitCreate();
    expect(target.innerHTML).toContain(SECRET);
    unmount(cmp!);
    cmp = null;
    await render();
    expect(target.innerHTML).not.toContain(SECRET);
  });

  it('checks the URL and the types before sending', async () => {
    api.on(`POST ${L}`, { status: 201, body: { subscription: hook(), secret: SECRET } });
    await render();
    await fillCreate('http://hooks.example.com/in');
    await submitCreate();
    expect(q('[data-testid="webhook-form"] [role="alert"]')!.textContent).toContain('https://');
    await fillCreate('https://user:pw@hooks.example.com/in');
    await submitCreate();
    expect(q('[data-testid="webhook-form"] [role="alert"]')!.textContent).toContain('inválido');
    expect(api.calls(`POST ${L}`)).toHaveLength(0);
  });

  const refusals: Array<[string, number, string, string]> = [
    ['no LUMI_SECRET_KEY (409)', 409, 'secret_key_missing', 'LUMI_SECRET_KEY'],
    ['no LUMI_SECRET_KEY (503)', 503, 'unavailable', 'LUMI_SECRET_KEY'],
    ['an unverified receiver', 422, 'endpoint_unverified', 'desafio'],
    ['a blocked destination', 422, 'destination_blocked', 'endereços públicos'],
    ['the book limit', 409, 'webhook_limit', '(10)'],
    ['a mirror', 403, 'mirror_read_only', 'espelho'],
  ];
  for (const [name, status, code, text] of refusals) {
    it(`refuses calmly: ${name}`, async () => {
      api.on(`POST ${L}`, { status, body: { error: code } });
      await render();
      await fillCreate('https://hooks.example.com/in');
      await submitCreate();
      expect(q('[data-testid="integrations-error"]')!.textContent).toContain(text);
      expect(q('[data-testid="webhook-secret"]')).toBeNull();
      expect(q('[data-testid="webhook-form"]')).not.toBeNull();
    });
  }
});

describe('IntegrationsTab: row actions', () => {
  it('rotates with the chosen overlap and shows the new secret once', async () => {
    api.on(`POST ${L}/${ID}/rotate`, { status: 200, body: { subscription: hook({ rotating: true }), secret: SECRET2 } });
    await render();
    await click(btn('Rotacionar segredo'));
    const sel = q<HTMLSelectElement>('[data-testid="webhook-row"] select')!;
    sel.value = '72';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    await click(btn('Rotacionar'));
    expect(api.calls(`POST ${L}/${ID}/rotate`)[0].body).toEqual({ overlap_seconds: 72 * 3600 });
    expect(q('[data-testid="webhook-secret-value"]')!.textContent).toBe(SECRET2);
    expect(q('[data-testid="webhook-secret"]')!.textContent).toContain('72 h');
    expect(q('[data-testid="webhook-row"]')!.textContent).toContain('dois segredos válidos');
  });

  it('pauses, resumes and deletes after an inline confirm', async () => {
    api
      .on(`PATCH ${L}/${ID}`, (r) => ({ status: 200, body: hook({ status: r.body.status }) }))
      .on(`DELETE ${L}/${ID}`, { status: 204 });
    await render();
    await click(btn('Pausar'));
    expect(api.calls(`PATCH ${L}/${ID}`)[0].body).toEqual({ status: 'paused' });
    expect(q('[data-testid="webhook-row"]')!.textContent).toContain('pausada');
    await click(btn('Retomar'));
    expect(api.calls(`PATCH ${L}/${ID}`)[1].body).toEqual({ status: 'active' });
    await click(btn('Excluir'));
    expect(api.calls(`DELETE ${L}/${ID}`)).toHaveLength(0);
    expect(q('[data-testid="webhook-row"] [role="alert"]')!.textContent).toContain('hooks.example.com');
    // The way out has the focus, and is the first button.
    expect(document.activeElement?.textContent).toBe('Cancelar');
    expect(q('[data-testid="webhook-row"] .row-actions button')).toBe(document.activeElement);
    await click(q('[data-testid="row-yes"]')!);
    expect(api.calls(`DELETE ${L}/${ID}`)).toHaveLength(1);
    expect(q('[data-testid="webhook-row"]')).toBeNull();
    expect(document.activeElement?.getAttribute('data-testid')).toBe('webhook-add');
  });

  it('a deletion without an answer closes the question after the limit and reads the list again', async () => {
    await render();
    const real = h.client.request.bind(h.client);
    h.client.request = (path: string, o?: { method?: string; signal?: AbortSignal }) =>
      o?.method === 'DELETE' ? new Promise((_, no) => o.signal!.addEventListener('abort', () => no(new Error('aborted')))) : real(path, o);
    await click(btn('Excluir'));
    vi.useFakeTimers();
    try {
      q('[data-testid="row-yes"]')!.click();
      await vi.advanceTimersByTimeAsync(ANSWER_MS - 1);
      expect(q('[data-testid="row-question"]')).not.toBeNull();
      await vi.advanceTimersByTimeAsync(1);
    } finally {
      vi.useRealTimers();
    }
    await settle();
    expect(q('[data-testid="row-question"]')).toBeNull();
    expect(target.textContent).toContain('Sem resposta do servidor. Confira a lista antes de repetir.');
    expect(q('[data-testid="webhook-row"]')).not.toBeNull();
  });

  it('tests the receiver; a 429 is a calm line, not an error', async () => {
    let n = 0;
    api.on(`POST ${L}/${ID}/test`, () => (++n === 1
      ? { status: 200, body: { ok: true, status: 204, latency_ms: 87 } }
      : { status: 429, body: { error: 'rate_limited' } }));
    await render();
    await click(btn('Testar'));
    expect(q('[data-testid="webhook-test-result"]')!.textContent).toContain('204 em 87 ms');
    await click(btn('Testar'));
    expect(q('[data-testid="webhook-test-result"]')!.textContent).toContain('aguarde alguns segundos');
    expect(q('[data-testid="integrations-error"]')).toBeNull();
  });

  it('lists deliveries and dead letters (ids only); redeliver and redrive', async () => {
    const d = (id: number, state: string, extra: Record<string, unknown> = {}) => ({
      id, event_id: `evt_${id}`, type: 'note.updated', sub_seq: id, state, attempts: 1, created_at: '2026-12-18T10:00:00Z', updated_at: '2026-12-18T10:00:00Z', ...extra,
    });
    api
      .on(`GET ${L}/${ID}/deliveries`, { status: 200, body: { items: [d(3, 'ok', { status: 200, latency_ms: 40 }), d(2, 'dead', { attempts: 12, error: 'http_5xx' }), d(1, 'dead')] } })
      .on(`POST ${L}/${ID}/deliveries/2/redeliver`, { status: 202, body: {} })
      .on(`POST ${L}/${ID}/redrive`, { status: 202, body: { count: 1 } });
    await render();
    await click(btn('Entregas'));
    expect(target.querySelectorAll('[data-testid="delivery-row"]')).toHaveLength(3);
    expect(target.querySelectorAll('[data-testid="dead-row"]')).toHaveLength(2);
    expect(q('[data-testid="webhook-deliveries"]')!.textContent).toContain('evt_2');
    expect(document.activeElement?.getAttribute('data-testid')).toBe('webhook-deliveries');
    await click(btn('Reenviar', q('[data-testid="dead-row"]')!));
    expect(api.calls(`POST ${L}/${ID}/deliveries/2/redeliver`)).toHaveLength(1);
    expect(target.querySelectorAll('[data-testid="dead-row"]')).toHaveLength(1);
    await click(q('[data-testid="webhook-redrive"]')!);
    expect(api.calls(`POST ${L}/${ID}/redrive`)).toHaveLength(1);
    expect(target.textContent).toContain('1 entregas voltaram para a fila');
    // Escape closes the deliveries only, focus back on the row
    const e = key(q('[data-testid="webhook-deliveries"]')!, 'Escape');
    await settle();
    expect(e.defaultPrevented).toBe(true);
    expect(q('[data-testid="webhook-deliveries"]')).toBeNull();
    expect(document.activeElement?.getAttribute('data-id')).toBe(ID);
  });

  it('turns the event log on', async () => {
    api.on(`PUT ${B}/event-log`, (r) => ({ status: 200, body: { log: r.body.log, enabled: true, head: 9, floor: 9 } }));
    await render();
    await click(q('[data-testid="event-log-toggle"]')!);
    expect(api.calls(`PUT ${B}/event-log`)[0].body).toEqual({ log: true });
    expect(q<HTMLInputElement>('[data-testid="event-log-toggle"]')!.checked).toBe(true);
  });
});

describe('IntegrationsTab: keyboard', () => {
  it('`a` opens the form with the cursor in the URL; Escape closes only the form', async () => {
    await render();
    const panel = q('[data-testid="integrations"]')!;
    const e = key(panel, 'a');
    await settle();
    expect(e.defaultPrevented).toBe(true);
    expect(document.activeElement?.getAttribute('data-testid')).toBe('webhook-url');
    const esc = key(document.activeElement!, 'Escape');
    await settle();
    expect(esc.defaultPrevented).toBe(true);
    expect(q('[data-testid="webhook-form"]')).toBeNull();
    expect(document.activeElement?.getAttribute('data-testid')).toBe('webhook-add');
  });
});
