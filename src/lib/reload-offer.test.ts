// @vitest-environment jsdom
//
// A tab older than the deploy: the second chunk that does not load offers the
// reload, when the server has another build; nothing reloads by itself.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { installReloadOffer } from './reload-offer.ts';
import { toasts } from './toasts.svelte.ts';

const reload = vi.fn();
const page = (entry: string) => `<!doctype html><script src="/theme-start.js"></script><script type="module" crossorigin src="${entry}"></script>`;
const server = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
let stop: () => void;
const settle = () => vi.advanceTimersByTimeAsync(0);
async function fail() {
  const e = new Event('vite:preloadError', { cancelable: true });
  window.dispatchEvent(e);
  await settle();
  return e;
}
const later = (ms = 5000) => vi.advanceTimersByTime(ms);
const labels = () => toasts.list.flatMap((t) => (t.actions ?? []).map((a) => a.label));
const press = (label: string) => {
  const t = toasts.list.find((x) => x.actions?.some((a) => a.label === label))!;
  toasts.dismiss(t.id); // as the stack does
  t.actions!.find((a) => a.label === label)!.run();
};

beforeEach(() => {
  vi.useFakeTimers();
  document.head.innerHTML = '<script type="module" src="/assets/index-old.js"></script>';
  server.mockImplementation(async () => new Response(page('/assets/index-new.js')));
  vi.stubGlobal('fetch', server);
  stop = installReloadOffer(reload);
});
afterEach(() => {
  stop();
  toasts.clear();
  document.head.innerHTML = '';
  document.body.innerHTML = '';
  reload.mockReset();
  server.mockReset();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('offers after a second failure, stays, and reloads only when pressed', async () => {
  for (let i = 0; i < 5; i++) await fail(); // the idle preload: one failure
  expect(server).not.toHaveBeenCalled();
  later();
  expect((await fail()).defaultPrevented).toBe(false); // the caller still gets its error
  await fail();
  expect(labels()).toEqual(['Recarregar']);
  expect(server).toHaveBeenCalledOnce();
  // Never the copy that the service worker keeps of /index.html, nor a cached one.
  expect(server.mock.calls[0]).toMatchObject(['/', { cache: 'no-store' }]);
  later(600_000);
  expect(labels()).toEqual(['Recarregar']);
  expect(reload).not.toHaveBeenCalled();
  press('Recarregar');
  expect(reload).toHaveBeenCalledOnce();
});

it('offers nothing when the server has this build, does not answer, or answers something else', async () => {
  const answers: Array<() => Promise<Response>> = [
    async () => new Response(page('/assets/index-old.js')),
    async () => { throw new TypeError('Failed to fetch'); },
    async () => new Response(page('/assets/index-new.js'), { status: 502 }),
    async () => new Response('<html>Entre na rede</html>'),
  ];
  await fail();
  for (const a of answers) {
    later();
    server.mockImplementationOnce(a);
    await fail();
    expect(toasts.list).toEqual([]);
  }
  later();
  await fail();
  expect(labels()).toEqual(['Recarregar']);
});

it('is offered again after it was dismissed, and never without a network', async () => {
  await fail();
  later();
  const net = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  await fail();
  expect(server).not.toHaveBeenCalled();
  net.mockReturnValue(true);
  await fail();
  toasts.dismiss(toasts.list[0].id);
  await fail();
  expect(labels()).toEqual(['Recarregar']);
});

it('the first failure is forgotten after a while', async () => {
  await fail();
  later(11 * 60_000);
  await fail();
  expect(server).not.toHaveBeenCalled();
  later();
  await fail();
  expect(labels()).toEqual(['Recarregar']);
});

it.each([
  ['a capture line', '<input type="text">', 'comprar pão'],
  ['a settings form', '<select><option>a</option><option selected>b</option></select>', null],
  ['the vimrc editor', '<div class="cm-content" contenteditable="true"></div>', null],
])('asks first while %s has something that was not saved', async (_what, html, text) => {
  document.body.innerHTML = html;
  const el = document.body.firstElementChild as HTMLInputElement;
  if (text) el.value = text;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  await fail();
  later();
  await fail();
  press('Recarregar');
  expect(reload).not.toHaveBeenCalled();
  expect(toasts.list.at(-1)!.text).toContain('não foi salvo');
  expect(labels()).toEqual(['Recarregar mesmo assim']);
  press('Recarregar mesmo assim');
  expect(reload).toHaveBeenCalledOnce();
});

it('does not ask for a field that is empty or gone, nor for the note, which saves itself', async () => {
  document.body.innerHTML = '<input id="empty"><input id="gone" value="x"><div data-pane="editor"><div class="cm-content" contenteditable="true"></div></div><div data-leaf="l2"><div class="cm-content" contenteditable="true"></div></div>';
  for (const el of document.querySelectorAll('input, .cm-content')) el.dispatchEvent(new Event('input', { bubbles: true }));
  document.querySelector('#gone')!.remove();
  await fail();
  later();
  await fail();
  press('Recarregar');
  expect(reload).toHaveBeenCalledOnce();
});
