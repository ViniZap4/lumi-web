// @vitest-environment jsdom
//
// The book shell's key surfaces in English (i18n): the `?` sheet, the
// palette, the context menu and the command legend; and a live switch
// back to pt-BR.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';
import HelpOverlay from './HelpOverlay.svelte';
import CommandPalette from './CommandPalette.svelte';
import ContextMenu from './ContextMenu.svelte';
import CommandLegend from './CommandLegend.svelte';
import { legendFor } from '../lib/legend.ts';
import { menuFor } from '../lib/context-actions.ts';
import { keymapFor } from '../lib/keymap-help.ts';
import { setLocale } from '../lib/i18n/core.svelte.ts';

let target: HTMLElement;
let cmp: Record<string, any> | null = null;

async function settle(): Promise<void> {
  for (let i = 0; i < 4; i++) {
    await tick();
    await new Promise((r) => setTimeout(r, 0));
  }
  flushSync();
}

beforeEach(async () => {
  if (!Element.prototype.animate) (Element.prototype as any).animate = () => ({ cancel() {}, finished: Promise.resolve(), onfinish: null });
  target = document.createElement('div');
  document.body.appendChild(target);
  await setLocale('en');
});
afterEach(async () => {
  if (cmp) unmount(cmp);
  cmp = null;
  target.remove();
  await setLocale('pt-BR');
});

describe('book shell in English', () => {
  it('the ? sheet: English titles and rows; `first` takes an id or the pt-BR title', async () => {
    cmp = mount(HelpOverlay, { target, props: { onclose: () => {}, first: 'Início' } });
    await settle();
    expect(target.querySelector('#help-title')?.textContent).toBe('Keys');
    const titles = Array.from(target.querySelectorAll('h3')).map((h) => h.textContent);
    expect(titles[0]).toBe('Home');
    expect(titles).toContain('Panes');
    expect(target.textContent).toContain('open in a split right / below');
    expect(keymapFor(true).find((s) => s.id === 'links')!.rows[0][0]).toBe('gf  ⏎  click');
  });

  it('the palette', async () => {
    cmp = mount(CommandPalette, { target, props: { commands: [{ id: 'x', title: 'X', run: () => {} }], onclose: () => {} } });
    await settle();
    const input = target.querySelector<HTMLInputElement>('input')!;
    expect(input.placeholder).toBe('Search notes and commands');
    expect(target.textContent).toContain('Commands');
  });

  it('the context menu of a note', async () => {
    const note = { kind: 'note', key: 'n:a', name: 'a', path: 'a.md', note: { id: 'a' } } as any;
    cmp = mount(ContextMenu, { target, props: { x: 0, y: 0, items: menuFor(note, { canPaste: true }), onrun: () => {}, onclose: () => {} } });
    await settle();
    const labels = Array.from(document.querySelectorAll('[role="menuitem"]')).map((b) => b.textContent ?? '');
    expect(labels.some((l) => l.includes('Open right'))).toBe(true);
    expect(labels.some((l) => l.includes('Copy markdown link'))).toBe(true);
  });

  it('the command legend, and a live switch back to pt-BR', async () => {
    cmp = mount(CommandLegend, { target, props: { items: legendFor('reader'), onaction: () => {} } });
    await settle();
    const legend = target.querySelector('[data-testid="command-legend"]')!;
    expect(legend.getAttribute('aria-label')).toBe('Command legend');
    expect(legend.textContent).toContain('half page');
    await setLocale('pt-BR');
    await settle();
    expect(legend.getAttribute('aria-label')).toBe('Legenda de comandos');
    expect(legend.textContent).toContain('meia página');
  });
});
