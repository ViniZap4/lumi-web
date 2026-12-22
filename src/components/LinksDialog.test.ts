// @vitest-environment jsdom
// "Só mover" that cannot keep the note's own images: by keyboard, a repeated
// Enter (the one that chose "Só mover") never updates the other notes.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import LinksDialog from './LinksDialog.svelte';

let cmp: Record<string, unknown> | null = null;
afterEach(() => {
  if (cmp) void unmount(cmp);
  cmp = null;
});
function open(tooMany: boolean) {
  const resolve = vi.fn();
  const onclose = vi.fn();
  cmp = mount(LinksDialog, { target: document.body, props: { dialog: { kind: 'moveAll', label: 'a.md → b/a.md', links: 2, notes: 1, tooMany, busy: false, error: null, resolve }, onclose } });
  flushSync();
  return { resolve, onclose };
}
const enter = (el: Element) => el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));

describe('the choice left when "Só mover" is not possible', () => {
  it('says why, and starts on "Cancelar"', () => {
    const { resolve } = open(false);
    expect(document.querySelector('[data-testid="links-move-all"]')!.textContent).toBe('Este servidor não consegue manter as imagens e os links da própria nota sem atualizar também os das outras. Dá para mover e atualizar 2 links em 1 nota, ou cancelar.');
    expect(document.activeElement?.textContent).toBe('Cancelar');
    enter(document.activeElement!);
    expect(resolve).not.toHaveBeenCalled();
    document.querySelector<HTMLElement>('[data-testid="links-confirm"]')!.click();
    expect(resolve).toHaveBeenCalledWith('rewrite');
  });
  it('too many notes: another reason; Esc cancels', () => {
    const { onclose, resolve } = open(true);
    expect(document.querySelector('[data-testid="links-move-all"]')!.textContent).toContain('notas demais');
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(onclose).toHaveBeenCalledOnce();
    expect(resolve).not.toHaveBeenCalled();
  });
});
