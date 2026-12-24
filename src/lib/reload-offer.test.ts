// @vitest-environment jsdom
//
// A tab older than the deploy: the second chunk that does not load offers the
// reload, when the server has another build; nothing reloads by itself.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installReloadOffer, reloadSafely } from './reload-offer.ts';
import { holdUnsaved, saving } from './unsaved.ts';
import { toasts } from './toasts.svelte.ts';

const reload = vi.fn();
const MARK = '<meta name="application-name" content="lumi" />';
const page = (entry: string, mark = MARK) => `<!doctype html>${mark}<script src="/theme-start.js"></script><script type="module" crossorigin src="${entry}"></script>`;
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

it('offers at the first failure of a part that nothing asks for again soon, and once', async () => {
  await fail(); // Vite's report of the same failure
  window.dispatchEvent(new Event('part-missing'));
  await settle();
  window.dispatchEvent(new Event('part-missing'));
  await settle();
  expect(labels()).toEqual(['Recarregar']);
  expect(server).toHaveBeenCalledOnce();
  expect(reload).not.toHaveBeenCalled();
});

it('offers nothing when the server has this build, does not answer, or answers something else', async () => {
  const answers: Array<() => Promise<Response>> = [
    async () => new Response(page('/assets/index-old.js')),
    async () => { throw new TypeError('Failed to fetch'); },
    async () => new Response(page('/assets/index-new.js'), { status: 502 }),
    async () => new Response('<html>Entre na rede</html>'),
    // A login page of whoever guards the address, a module of its own and all.
    async () => new Response(page('/assets/login-1.js', '<meta name="application-name" content="portal">')),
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

/** Two failures: the offer is up. */
async function offered() {
  await fail();
  later();
  await fail();
}
const typeIn = (el: HTMLInputElement, text: string) => {
  el.value = text;
  el.dispatchEvent(new Event('input', { bubbles: true }));
};

it.each([
  ['a capture line', '<input type="text">'],
  ['a comment', '<textarea></textarea>'],
])('asks first while %s has text', async (_what, html) => {
  document.body.innerHTML = html;
  typeIn(document.body.firstElementChild as HTMLInputElement, 'comprar pão');
  await offered();
  press('Recarregar');
  expect(reload).not.toHaveBeenCalled();
  expect(toasts.list.at(-1)!.text).toContain('não foi salvo');
  expect(labels()).toEqual(['Recarregar mesmo assim']);
  press('Recarregar mesmo assim');
  expect(reload).toHaveBeenCalledOnce();
});

it('asks while a view says that it holds something, and not after it left', async () => {
  let dirty = true;
  const leave = holdUnsaved(() => dirty);
  await offered();
  press('Recarregar');
  expect(reload).not.toHaveBeenCalled();
  dirty = false;
  press('Recarregar mesmo assim');
  expect(reload).toHaveBeenCalledOnce();
  dirty = true;
  leave();
  toasts.clear();
  await fail();
  press('Recarregar');
  expect(reload).toHaveBeenCalledTimes(2);
});

it('does not ask for a field that is empty, gone, a search, or of a view that answers for it; nor for the note', async () => {
  document.body.innerHTML = `<input id="empty"><input id="gone" value="x"><input type="search" value="x"><input role="combobox" value="x"><input type="checkbox">
    <div data-no-draft><input value="salvo"></div><div data-pane="editor"><div class="cm-content" contenteditable="true"></div></div><div data-leaf="l2"><div class="cm-content" contenteditable="true"></div></div>`;
  for (const el of document.querySelectorAll('input, .cm-content')) el.dispatchEvent(new Event('input', { bubbles: true }));
  document.querySelector('#gone')!.remove();
  await offered();
  press('Recarregar');
  expect(reload).toHaveBeenCalledOnce();
});

describe('a field that saves when it is left', () => {
  /** Answers the write that leaving the field sends. */
  let answer: { ok: () => void; no: () => void };
  let sent = 0;
  beforeEach(() => {
    sent = 0;
    document.body.innerHTML = '<input id="prop"><button>outro</button>';
    const el = document.querySelector<HTMLInputElement>('#prop')!;
    el.addEventListener('blur', () => {
      sent++;
      el.remove();
      void saving(new Promise<void>((ok, no) => (answer = { ok, no: () => no(new Error('409')) }))).catch(() => {});
    });
    el.focus();
    typeIn(el, 'alta');
  });

  it.each([
    ['by pointer: the press took the focus', () => document.querySelector('button')!.focus()],
    ['by keyboard or a hint: the field still has it', () => {}],
  ])('%s; the reload waits for the write', async (_how, leave) => {
    await offered();
    leave();
    press('Recarregar');
    await settle();
    expect(sent).toBe(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(reload).not.toHaveBeenCalled();
    answer.ok();
    await vi.advanceTimersByTimeAsync(1000);
    expect(reload).toHaveBeenCalledOnce();
    expect(toasts.list).toEqual([]);
  });

  it('says so when the write takes too long, and when it failed', async () => {
    await offered();
    press('Recarregar');
    await vi.advanceTimersByTimeAsync(6000);
    expect(reload).not.toHaveBeenCalled();
    expect(toasts.list.map((t) => t.text)).toEqual(['ainda há uma alteração sendo salva; recarregar agora pode perdê-la']);
    press('Recarregar mesmo assim');
    expect(reload).toHaveBeenCalledOnce();
    reload.mockReset();
    const again = saving(new Promise<void>((_, no) => setTimeout(() => no(new Error('409')), 500)));
    again.catch(() => {});
    answer.ok();
    await fail();
    press('Recarregar');
    await vi.advanceTimersByTimeAsync(2000);
    expect(reload).not.toHaveBeenCalled();
    expect(toasts.list.at(-1)!.text).toContain('não foi salvo');
  });
});

it('a reload asked for elsewhere protects unsent text the same way', async () => {
  const drop = holdUnsaved(() => true);
  reloadSafely();
  await settle();
  expect(reload).not.toHaveBeenCalled();
  press('Recarregar mesmo assim');
  expect(reload).toHaveBeenCalledOnce();
  drop();
  reload.mockReset();
  reloadSafely();
  await settle();
  expect(reload).toHaveBeenCalledOnce();
});
