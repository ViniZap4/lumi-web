// @vitest-environment jsdom
//
// A tab that is its own chunk: a line while it loads, a way out when it
// doesn't come, and the keyboard stays on the tab.

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { vaultMembers } from '../../lib/vaultmembers.svelte.ts';
import { vaults } from '../../lib/vaults.svelte.ts';

const chunk = vi.hoisted(() => ({ calls: 0, hold: null as null | Promise<void>, fail: false }));
vi.mock('../../views/vault/lazy.svelte.ts', async (real) => {
  const m = await real<typeof import('../../views/vault/lazy.svelte.ts')>();
  return {
    ...m,
    // Held back or refused, as a slow or a broken line does.
    lazyComponent: (load: () => Promise<{ default: unknown }>) =>
      m.lazyComponent(async () => {
        chunk.calls++;
        await chunk.hold;
        if (chunk.fail) throw new Error('no chunk');
        return load();
      }),
  };
});
const reload = vi.hoisted(() => vi.fn());
vi.mock('../../lib/reload-offer.ts', async (real) => ({ ...(await real<typeof import('../../lib/reload-offer.ts')>()), reloadSafely: reload }));
import BookSettingsPage from './BookSettingsPage.svelte';

let target: HTMLElement;
let page: any;
const settle = async () => {
  for (let i = 0; i < 6; i++) {
    await tick();
    await new Promise((r) => setTimeout(r, 0));
  }
  flushSync();
};
const panel = () => target.querySelector<HTMLElement>('[role="tabpanel"]');
const onTab = (t: string) => document.activeElement?.id === `vs-tab-${t}`;

beforeEach(async () => {
  chunk.calls = 0;
  chunk.fail = false;
  vi.spyOn(vaults, 'selectedID', 'get').mockReturnValue('v1');
  vi.spyOn(vaultMembers, 'openVault').mockResolvedValue(undefined);
  target = document.createElement('div');
  document.body.appendChild(target);
});
afterEach(() => {
  void unmount(page);
  target.remove();
  vi.restoreAllMocks();
});
async function open(tab: string): Promise<() => Promise<void>> {
  let go = () => {};
  chunk.hold = new Promise((r) => (go = r));
  page = mount(BookSettingsPage, { target, props: { request: { tab }, autofocus: true } });
  await settle();
  return async () => {
    go();
    await vi.waitFor(async () => {
      await settle();
      expect(panel()?.dataset.loading).toBeUndefined();
    }, { timeout: 20_000 });
  };
}

it('while it loads: a line that says so, the focus on the tab before and after', async () => {
  const arrive = await open('folders');
  expect(panel()!.querySelector('[role="status"]')!.textContent).toBe('Carregando…');
  expect(panel()!.id).toBe('vs-panel-folders');
  expect(onTab('folders')).toBe(true);
  await arrive();
  expect(target.textContent).not.toContain('Não foi possível carregar esta aba.');
  expect(onTab('folders')).toBe(true);
}, 30_000);

it('`l` pressed early enters the tab once it is there', async () => {
  const arrive = await open('ai');
  page.enter();
  expect(onTab('ai')).toBe(true);
  await arrive();
  // Its own data comes later still.
  const b = document.createElement('button');
  panel()!.append(b);
  await settle();
  expect(panel()!.contains(document.activeElement)).toBe(true);
}, 30_000);

it('left before it arrives: nothing opens late, the focus stays on the new tab', async () => {
  const arrive = await open('folders');
  page.enter();
  page.goTab(1);
  await settle();
  await arrive();
  expect(target.querySelector('#vs-panel-folders')).toBeNull();
  expect(onTab('people')).toBe(true);
}, 30_000);

it('it does not come: the sentence and "Tentar de novo", which asks again and keeps the keyboard', async () => {
  chunk.fail = true;
  const arrive = await open('folders');
  await arrive();
  const box = target.querySelector<HTMLElement>('[data-testid="tab-failed"]')!;
  expect(box.getAttribute('role')).toBe('alert');
  expect(box.textContent).toContain('Não foi possível carregar esta aba.');
  expect(chunk.calls).toBe(1);
  chunk.fail = false;
  box.querySelector('button')!.focus();
  box.querySelector('button')!.click();
  await vi.waitFor(async () => {
    await settle();
    expect(target.querySelector('.waiting')).toBeNull();
  }, { timeout: 20_000 });
  expect(chunk.calls).toBe(2);
  expect(onTab('folders')).toBe(true);
}, 30_000);

const lines = () => [target.querySelector('[data-testid="tab-failed"] span')!.textContent, target.querySelector('[data-testid="tab-failed"] button')!.textContent];
const RELOAD = ['Esta aba não carregou. Recarregue a página para abri-la.', 'Recarregar'];

it('it fails again: no button that cannot work, the reload that protects unsent text instead', async () => {
  chunk.fail = true;
  const arrive = await open('folders');
  await arrive();
  target.querySelector<HTMLElement>('[data-testid="tab-failed"] button')!.click();
  await vi.waitFor(async () => {
    await settle();
    expect(lines()).toEqual(RELOAD);
  }, { timeout: 20_000 });
  expect(reload).not.toHaveBeenCalled();
  target.querySelector<HTMLElement>('[data-testid="tab-failed"] button')!.click();
  expect(reload).toHaveBeenCalledOnce();
  expect(chunk.calls).toBe(2);
}, 30_000);

it('a browser that remembers the failure gets the reload at once; without a network, never', async () => {
  Object.defineProperty(navigator, 'userAgentData', { value: {}, configurable: true });
  try {
    chunk.fail = true;
    await (await open('folders'))();
    expect(lines()).toEqual(RELOAD);
    void unmount(page);
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await (await open('folders'))();
    expect(lines()[1]).toBe('Tentar de novo');
  } finally {
    delete (navigator as { userAgentData?: unknown }).userAgentData;
  }
}, 30_000);
