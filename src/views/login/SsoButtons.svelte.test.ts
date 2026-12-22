// @vitest-environment jsdom
// "Entrar com …": what was chosen at the click is what is used, and a
// view closed meanwhile starts nothing.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';

const started = vi.hoisted(() => vi.fn(async (_: { remember: boolean }) => {}));
vi.mock('../../lib/sso.ts', () => ({ startSso: started }));
vi.mock('../../lib/auth-second.ts', () => ({ ssoProviders: async () => [{ id: 'p', slug: 'p', display_name: 'P' }] }));
const { default: SsoButtons } = await import('./SsoButtons.svelte');

let target: HTMLElement;
let cmp: Record<string, unknown> | null = null;
let answer: () => void;
const props = $state({ server: 'https://a.work.com', remember: true, probe: () => new Promise((r) => (answer = () => r({ ok: true, serverUrl: 'https://a.work.com', info: null }))) });
const later = () => new Promise((r) => setTimeout(r, 0));

beforeEach(async () => {
  started.mockClear();
  props.remember = true;
  target = document.body.appendChild(document.createElement('div'));
  cmp = mount(SsoButtons, { target, props: props as never });
  await vi.waitFor(() => expect(target.querySelector('button')).not.toBeNull());
  target.querySelector('button')!.click();
  flushSync();
});
afterEach(() => {
  if (cmp) void unmount(cmp);
  target.remove();
});

describe('the sign-in with a provider', () => {
  it('keeps the "remember" of the click', async () => {
    props.remember = false;
    flushSync();
    answer();
    await vi.waitFor(() => expect(started).toHaveBeenCalledOnce());
    expect(started.mock.calls[0][0].remember).toBe(true);
  });
  it('closed while the server is asked: goes nowhere', async () => {
    void unmount(cmp!);
    cmp = null;
    answer();
    await later();
    await later();
    expect(started).not.toHaveBeenCalled();
  });
});
