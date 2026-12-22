// @vitest-environment jsdom
//
// A toast never waits for the lazy half of the stack: error messages and
// "Desfazer" are on the page, and heard once, while the chunk is on its way
// and when it never arrives.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { flushSync, mount, unmount } from 'svelte';

type Lazy = import('../views/vault/lazy.svelte.ts').LazyComponent<never>;
/** The stack keeps one chunk for the app; here each test has its own. */
const net = vi.hoisted(() => ({ loads: 0, item: null as unknown, fresh: () => {}, answer: (() => new Promise(() => {})) as () => Promise<unknown> }));
vi.mock('../views/vault/lazy.svelte.ts', async (orig) => {
  const real = await orig<typeof import('../views/vault/lazy.svelte.ts')>();
  const item = () => net.item as Lazy;
  return {
    ...real,
    whenIdle: () => () => {},
    lazyComponent: (load: () => Promise<{ default: never }>) => {
      net.fresh = () => void (net.item = real.lazyComponent(() => (net.loads++, net.answer().then(load))));
      return { get current() { return item().current; }, get ready() { return item().ready; }, preload: () => item().preload() };
    },
  };
});
import { toasts } from '../lib/toasts.svelte.ts';
import ToastStack from './ToastStack.svelte';

const proto = Element.prototype as unknown as Record<string, unknown>;
proto.getAnimations ??= () => [];
proto.animate ??= () => ({ cancel() {}, finish() {}, onfinish: null, currentTime: 0, playState: 'finished' });

let stop = (): void => {};
function show() {
  const target = document.body.appendChild(document.createElement('div'));
  const cmp = mount(ToastStack, { target });
  flushSync();
  stop = () => {
    toasts.clear();
    void unmount(cmp);
    target.remove();
  };
  const region = target.querySelector('[role="status"]')!;
  /** Every text that enters the region: what a screen reader says. */
  const said: string[] = [];
  const seen = new MutationObserver((l) => l.forEach((m) => m.addedNodes.forEach((n) => n.textContent?.trim() && said.push(n.textContent.trim()))));
  seen.observe(region, { childList: true, subtree: true, characterData: true });
  const push = (...a: Parameters<typeof toasts.push>) => {
    toasts.push(...a);
    flushSync();
  };
  return { target, region, said, push, all: () => [...target.querySelectorAll<HTMLElement>('[data-testid="toast"]')] };
}
beforeEach(() => {
  net.loads = 0;
  net.answer = () => new Promise(() => {});
  net.fresh();
});
afterEach(() => stop());

describe('a toast without its chunk', () => {
  it('the warning, its action and the dismiss button are there at once', async () => {
    const m = show();
    expect(m.region.getAttribute('aria-live')).toBe('polite');
    const run = vi.fn();
    m.push('3 edições não foram enviadas', 'warn', 0, { label: 'Desfazer', run });
    const [t] = m.all();
    expect(m.region.contains(t)).toBe(true);
    expect(t.textContent).toContain('3 edições não foram enviadas');
    expect(t.classList.contains('warn')).toBe(true);
    expect([...t.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual(['Desfazer', 'Dispensar']);
    t.querySelector<HTMLElement>('[data-testid="toast-action"]')!.click();
    flushSync();
    expect(run).toHaveBeenCalledOnce();
    expect(m.all()).toEqual([]);
    // Several actions (a reminder), and the dismiss button.
    m.push('Lembrete', 'info', 0, [{ label: 'Concluir', run }, { label: 'Adiar', run }], 'bell');
    expect(m.all()[0].querySelectorAll('[data-testid="toast-action"]')).toHaveLength(2);
    expect(m.region.querySelector('[role="group"], [aria-label*="Lembrete"]')).toBeNull(); // its text is said once
    m.all()[0].querySelector<HTMLElement>('[aria-label="Dispensar"]')!.click();
    flushSync();
    expect(toasts.list).toEqual([]);
    expect(run).toHaveBeenCalledOnce();
  });

  it('a failed load loses nothing; the next toast asks again, and is drawn too', async () => {
    net.answer = () => Promise.reject(new TypeError('Failed to fetch dynamically imported module'));
    const m = show();
    m.push('primeiro', 'error', 0);
    await vi.waitFor(() => expect(net.loads).toBe(1));
    await new Promise((r) => setTimeout(r));
    m.push('segundo', 'warn', 0);
    expect(net.loads).toBe(2);
    expect(m.all().map((t) => t.querySelector('span')!.textContent)).toEqual(['primeiro', 'segundo']);
  });

  it('when the chunk arrives nothing is said twice, and the focus stays on its button', async () => {
    let arrive = (): void => {};
    net.answer = () => new Promise<void>((r) => (arrive = r));
    const m = show();
    m.push('Nota apagada', 'info', 0, { label: 'Desfazer', run() {} });
    const [first] = m.all();
    const button = first.querySelector<HTMLElement>('[data-testid="toast-action"]')!;
    button.focus();
    arrive();
    m.push('durante', 'info', 0);
    await vi.waitFor(() => expect((net.item as Lazy).ready).toBe(true), 10_000);
    flushSync();
    m.push('depois', 'info', 0);
    await vi.waitFor(() => expect(m.target.querySelector('.toast-item')?.textContent).toBe('depois'));
    expect(m.all()).toHaveLength(3);
    expect(m.all()[0]).toBe(first);
    expect(document.activeElement).toBe(button);
    for (const text of ['Nota apagada', 'durante', 'depois']) expect(m.said.filter((x) => x.includes(text))).toHaveLength(1);
    m.push('Lembrete', 'info', 0, [{ label: 'Concluir', run() {} }], 'bell');
    await vi.waitFor(() => expect(m.target.querySelector('.toast.multi')).not.toBeNull());
    expect(m.region.querySelector('[role="group"], [aria-label*="Lembrete"]')).toBeNull();
    expect(m.region.getAttribute('aria-atomic')).toBe('false'); // role=status says all of it again otherwise
  });
});
