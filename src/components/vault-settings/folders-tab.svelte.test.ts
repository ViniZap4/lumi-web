// @vitest-environment jsdom
//
// Book settings → Pastas (SPEC-TEMPLATES §3): the templates folder and
// the folder rules; the shared normaliser refuses locally (inline, Save
// off), the server's 422 lands on the rule it names, a save PATCHes
// `templates` + `rules` only.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';

const h = vi.hoisted(() => ({ client: null as any, list: [] as unknown[] }));
vi.mock('../../lib/books.svelte.ts', () => ({ books: { clientForVault: () => h.client, isReadOnly: () => false } }));
vi.mock('../../lib/templates/templates.ts', () => ({
  listTemplates: async () => ({ folder: 'Modelos', templates: h.list }),
  createExampleTemplates: async () => 0,
  opMessage: (_e: unknown, f: string) => f,
  setTemplateConfig: () => {},
}));

import FoldersTab from './FoldersTab.svelte';
import { vaults } from '../../lib/vaults.svelte.ts';
import { FakeAIApi } from '../../test/fake-ai-api.ts';

const P = '/api/vaults/v1/settings';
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
async function render(canManageVault = true): Promise<void> {
  cmp = mount(FoldersTab, { target, props: { s: { canManageVault } as any } });
  await settle();
}
const q = <T extends Element>(sel: string) => target.querySelector<T>(sel);
const qa = <T extends Element>(sel: string) => [...target.querySelectorAll<T>(sel)];
function type(el: HTMLInputElement, v: string): void {
  el.value = v;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
}

beforeEach(() => {
  vaults.selectedID = 'v1';
  h.list = [
    { path: 'Modelos/Projeto.md', name: 'Projeto', kind: 'markdown', preview: '# {{title}}' },
    { path: 'Modelos/Mapa.canvas', name: 'Mapa', kind: 'canvas' },
  ];
  api = new FakeAIApi()
    .on(`GET ${P}`, {
      status: 200,
      body: { timezone: 'America/Sao_Paulo', daily: { folder: 'Diário' }, templates: { folder: 'Modelos' }, rules: [{ folder: 'Projetos', template: 'Modelos/Projeto.md', name: '{{date:YYYY}} {{title}}' }] },
    })
    .on(`PATCH ${P}`, (req) => ({ status: 200, body: { timezone: 'America/Sao_Paulo', daily: { folder: 'Diário' }, ...req.body } }));
  h.client = api.client;
  target = document.createElement('div');
  document.body.appendChild(target);
});
afterEach(() => {
  if (cmp) unmount(cmp);
  cmp = null;
  target.remove();
});

describe('FoldersTab', () => {
  it('shows the rules with a live file-name example', async () => {
    await render();
    expect(qa('[data-testid="folder-rule"]')).toHaveLength(1);
    expect(q<HTMLInputElement>('[data-testid="templates-folder"]')!.value).toBe('Modelos');
    expect(target.textContent).toMatch(/ex\.: \d{4} Minha nota\.md/);
    expect(q<HTMLButtonElement>('[data-testid="folders-save"]')!.disabled).toBe(true);
  });

  it('refuses a duplicate folder locally, inline on the rule', async () => {
    await render();
    q<HTMLButtonElement>('[data-testid="folders-add"]')!.click();
    flushSync();
    const inputs = qa<HTMLInputElement>('input[aria-label^="Pasta da regra"]');
    type(inputs[1], 'Projetos/');
    const bad = qa('[data-testid="folder-rule"]')[1];
    expect(bad.textContent).toContain('Regra 2: pasta repetida');
    expect(q<HTMLButtonElement>('[data-testid="folders-save"]')!.disabled).toBe(true);
  });

  it('PATCHes templates and rules; a 422 lands on the rule it names', async () => {
    await render();
    q<HTMLButtonElement>('[data-testid="folders-add"]')!.click();
    flushSync();
    type(qa<HTMLInputElement>('input[aria-label^="Pasta da regra"]')[1], 'Inbox');
    (qa<HTMLInputElement>('.rule input[type=checkbox]')[1]).click();
    flushSync();
    q<HTMLButtonElement>('[data-testid="folders-save"]')!.click();
    await settle();
    const body = api.calls(`PATCH ${P}`)[0].body;
    expect(body).toEqual({
      templates: { folder: 'Modelos' },
      rules: [
        { folder: 'Projetos', template: 'Modelos/Projeto.md', name: '{{date:YYYY}} {{title}}' },
        { folder: 'Inbox', promote_target: true },
      ],
    });
    expect(target.textContent).toContain('Salvo.');

    api.on(`PATCH ${P}`, { status: 422, body: { error: 'invalid_settings', message: 'rule 2: invalid template path' } });
    type(qa<HTMLInputElement>('input[aria-label^="Pasta da regra"]')[1], 'Inbox2');
    q<HTMLButtonElement>('[data-testid="folders-save"]')!.click();
    await settle();
    expect(qa('[data-testid="folder-rule"]')[1].textContent).toContain('Regra 2: caminho de modelo inválido');
  });

  it('is read-only without vault.manage', async () => {
    await render(false);
    expect(q('[data-testid="folders-save"]')).toBeNull();
    expect((q('.rule fieldset') as HTMLFieldSetElement).disabled).toBe(true);
  });

  it('a failed read cannot be edited or saved, and leaves nothing unsaved', async () => {
    api.on(`GET ${P}`, { status: 503, body: { error: 'unavailable', message: 'unavailable' } });
    let hold: (() => string | null) | null = null;
    cmp = mount(FoldersTab, { target, props: { s: { canManageVault: true, hold: (f: () => string | null) => (hold = f) } as any } });
    await settle();
    expect(q('[data-testid="folders-read-error"]')).not.toBeNull();
    expect(q('[data-testid="templates-folder"]')).toBeNull();
    expect(q('[data-testid="folders-save"]')).toBeNull();
    expect(hold!()).toBeNull();
  });
});
