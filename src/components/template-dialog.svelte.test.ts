// @vitest-environment jsdom
//
// The template picker (SPEC-TEMPLATES §6.2): a live preview with the
// placeholders rendered, the final path named by the folder's rule,
// Enter picks; an empty folder offers the example templates; insert
// lists markdown templates only.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';

const h = vi.hoisted(() => ({ list: [] as unknown[], rules: [] as unknown[], examples: vi.fn(async () => 4) }));
vi.mock('../lib/books.svelte.ts', () => ({ books: { isReadOnly: () => false } }));
vi.mock('../lib/templates/templates.ts', () => ({
  listTemplates: async () => ({ folder: 'Modelos', templates: h.list }),
  templateConfig: async () => ({ folder: 'Modelos', rules: h.rules }),
  createExampleTemplates: h.examples,
  opMessage: (_e: unknown, f: string) => f,
}));

import TemplateDialog from './TemplateDialog.svelte';
import { vaults } from '../lib/vaults.svelte.ts';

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
const q = <T extends Element>(sel: string) => target.querySelector<T>(sel);
const qa = <T extends Element>(sel: string) => [...target.querySelectorAll<T>(sel)];
function type(el: HTMLInputElement, v: string): void {
  el.value = v;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
}
function key(k: string, el: Element = q('[data-testid="template-dialog"]')!): void {
  el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  flushSync();
}

beforeEach(() => {
  vaults.selectedID = 'v1';
  h.list = [
    { path: 'Modelos/Projeto.md', name: 'Projeto', kind: 'markdown', preview: '# {{title}}\nInício: {{date:YYYY}}' },
    { path: 'Modelos/Mapa.canvas', name: 'Mapa', kind: 'canvas' },
  ];
  h.rules = [{ folder: 'Projetos', name: '{{date:YYYY}} {{title}}' }];
  target = document.createElement('div');
  document.body.appendChild(target);
});
afterEach(() => {
  if (cmp) unmount(cmp);
  cmp = null;
  target.remove();
});

describe('TemplateDialog', () => {
  it('new: preview renders placeholders, the rule names the path, Enter picks', async () => {
    const onpick = vi.fn(async () => null);
    cmp = mount(TemplateDialog, { target, props: { state: { mode: 'new', folder: 'Projetos', vaultID: 'v1' }, onpick, onclose: () => {} } });
    await settle();
    // row 0 is "Sem modelo"; move to Projeto
    type(q<HTMLInputElement>('[data-testid="template-name"]')!, 'Plano');
    key('ArrowDown');
    const year = String(new Date().getFullYear());
    expect(q('[data-testid="template-preview"]')!.textContent).toContain('# Plano');
    expect(q('[data-testid="template-preview"]')!.textContent).toContain(`Início: ${year}`);
    expect(q('[data-testid="template-path"]')!.textContent).toContain(`Projetos/${year} Plano.md`);
    key('Enter', q('[data-testid="template-name"]')!);
    await settle();
    expect(onpick).toHaveBeenCalledWith(expect.objectContaining({ path: 'Modelos/Projeto.md' }), 'Plano', 'Projetos');
  });

  it('insert lists markdown templates only, without the "none" row', async () => {
    cmp = mount(TemplateDialog, { target, props: { state: { mode: 'insert', vaultID: 'v1' }, onpick: async () => null, onclose: () => {} } });
    await settle();
    expect(qa('[data-testid="template-row"]').map((r) => r.textContent?.trim())).toEqual(['Projeto']);
  });

  it('an empty folder offers the example templates', async () => {
    h.list = [];
    cmp = mount(TemplateDialog, { target, props: { state: { mode: 'insert', vaultID: 'v1' }, onpick: async () => null, onclose: () => {} } });
    await settle();
    const b = q<HTMLButtonElement>('[data-testid="template-examples"]')!;
    expect(b).not.toBeNull();
    b.click();
    await settle();
    expect(h.examples).toHaveBeenCalledWith('v1', 'Modelos', new Set());
  });

  it('Esc closes', async () => {
    const onclose = vi.fn();
    cmp = mount(TemplateDialog, { target, props: { state: { mode: 'insert', vaultID: 'v1' }, onpick: async () => null, onclose } });
    await settle();
    key('Escape');
    expect(onclose).toHaveBeenCalled();
  });
});
