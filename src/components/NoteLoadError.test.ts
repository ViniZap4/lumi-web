// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import NoteLoadError from './NoteLoadError.svelte';

let cmp: Record<string, unknown>;
const show = (props: { detail: string; plain?: boolean; retry?: () => void }): HTMLElement => {
  cmp = mount(NoteLoadError, { target: document.body, props });
  flushSync();
  return document.querySelector<HTMLElement>('[role="alert"]')!;
};
afterEach(() => void unmount(cmp));

it("a server's code comes after words, with a way to try again", () => {
  const retry = vi.fn();
  const el = show({ detail: 'internal', retry });
  expect(el.querySelector('p')!.textContent).toBe('Não foi possível abrir esta nota. internal');
  el.querySelector('button')!.click();
  expect(retry).toHaveBeenCalledTimes(1);
});
it('a whole sentence stands alone; a note that is not ours to read has no button', () => {
  const el = show({ detail: 'Sem conexão. Esta nota ainda não tem cópia neste aparelho.', plain: true });
  expect(el.textContent!.trim()).toBe('Sem conexão. Esta nota ainda não tem cópia neste aparelho.');
  expect(el.querySelector('button')).toBeNull();
});
