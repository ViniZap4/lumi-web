// @vitest-environment jsdom
//
// Book settings → Tarefas: a book whose statuses could not be read is never
// editable, so a save cannot replace them with the defaults.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';

const h = vi.hoisted(() => ({ client: null as any }));
vi.mock('../../lib/books.svelte.ts', () => ({ books: { clientForVault: () => h.client, isReadOnly: () => false } }));

import TasksTab from './TasksTab.svelte';
import { VaultSettingsController } from './settings.svelte.ts';
import { hasUnsaved } from '../../lib/unsaved.ts';
import { vaults } from '../../lib/vaults.svelte.ts';
import { FakeAIApi } from '../../test/fake-ai-api.ts';

const P = '/api/vaults/v1/settings';
let target: HTMLElement;
let cmp: Record<string, any> | null = null;
const q = (id: string) => target.querySelector(`[data-testid="${id}"]`);

async function render(status: number, body: unknown): Promise<() => string | null> {
  h.client = new FakeAIApi().on(`GET ${P}`, { status, body }).client;
  let hold: () => string | null = () => null;
  cmp = mount(TasksTab, { target, props: { s: { canManageVault: true, hold: (f: () => string | null) => (hold = f) } as any } });
  for (let i = 0; i < 6; i++) {
    await tick();
    await new Promise((r) => setTimeout(r, 0));
  }
  flushSync();
  return () => hold();
}

beforeEach(() => {
  vaults.selectedID = 'v1';
  target = document.createElement('div');
  document.body.appendChild(target);
});
afterEach(() => {
  if (cmp) unmount(cmp);
  cmp = null;
  target.remove();
});

describe('TasksTab', () => {
  it('a failed read shows the error and offers no save', async () => {
    const held = await render(503, { error: 'unavailable', message: 'unavailable' });
    expect(q('tasks-read-error')).not.toBeNull();
    expect(q('task-status-save')).toBeNull();
    expect(q('task-status-reset')).toBeNull();
    expect(held()).toBeNull();
  });

  it('a good read is editable', async () => {
    await render(200, { timezone: 'America/Sao_Paulo' });
    expect(q('tasks-read-error')).toBeNull();
    expect(q('task-status-save')).not.toBeNull();
  });

  it('a status added or removed with the buttons counts as unsaved until it is saved or the tab goes', async () => {
    h.client = new FakeAIApi().on(`GET ${P}`, { status: 200, body: { timezone: 'America/Sao_Paulo' } }).client;
    const s = new VaultSettingsController();
    Object.defineProperty(s, 'canManageVault', { value: true });
    const stop = $effect.root(() => s.install());
    cmp = mount(TasksTab, { target, props: { s } });
    await vi.waitFor(() => { flushSync(); expect(q('task-status-save')).not.toBeNull(); });
    expect(hasUnsaved()).toBe(false);
    target.querySelector<HTMLElement>('[data-testid="task-status-add"], .row-actions button:not([data-testid])')!.click();
    flushSync();
    expect(hasUnsaved()).toBe(true);
    unmount(cmp);
    cmp = null;
    expect(hasUnsaved()).toBe(false);
    s.lastCreatedURL = 'https://lumi.example/i/x'; // shown once
    expect(hasUnsaved()).toBe(true);
    stop();
    expect(hasUnsaved()).toBe(false);
  });
});
