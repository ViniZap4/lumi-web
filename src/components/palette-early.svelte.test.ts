// @vitest-environment jsdom
//
// The palette acts on the keys pressed before it was there: Enter runs a row
// of the whole list, never one that nobody chose.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';

const settings = vi.hoisted(() => ({ wait: Promise.resolve() as Promise<void> }));
vi.mock('../lib/settings/palette-hook.svelte.ts', () => ({ loadSettingsPalette: () => settings.wait, settingsPaletteCommands: () => [] }));
import CommandPalette from './CommandPalette.svelte';

const proto = Element.prototype as unknown as Record<string, unknown>;
proto.getAnimations ??= () => [];
proto.animate ??= () => ({ cancel() {}, finish() {}, onfinish: null, currentTime: 0, playState: 'finished' });

let ran: string[] = [];
const cmd = (id: string) => ({ id, title: 'tema ' + id, run: () => void ran.push(id) });
let commands = $state([cmd('a'), cmd('b'), cmd('c')]);
let arrive: () => void;
let cmp: Record<string, any> | null = null;
const onclose = vi.fn(() => { if (cmp) void unmount(cmp); cmp = null; });
const input = () => document.querySelector<HTMLInputElement>('[data-testid="palette"] input');
const settle = async () => { for (let i = 0; i < 6; i++) { await tick(); await Promise.resolve(); } flushSync(); };
async function open(props: Record<string, unknown>) {
  cmp = mount(CommandPalette, { target: document.body, props: { get commands() { return commands; }, onclose, ...props } });
  await settle();
}
beforeEach(() => {
  ran = [];
  commands = [cmd('a'), cmd('b'), cmd('c')];
  settings.wait = new Promise((r) => (arrive = r));
  onclose.mockClear();
});
afterEach(() => {
  if (cmp) void unmount(cmp);
  cmp = null;
  document.body.innerHTML = '';
  vi.useRealTimers();
});

describe('keys pressed before the palette was there', () => {
  it('Enter waits for the settings commands and runs a row of the whole list', async () => {
    await open({ initialQuery: 'tema', initialKeys: ['ArrowUp', 'Enter'] });
    expect(ran).toEqual([]);
    input()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(ran).toEqual([]);
    commands = [...commands, cmd('ajuste')];
    arrive();
    await settle();
    expect(ran).toEqual(['ajuste']);
  });

  it('Tab, Shift+Tab, PageUp and PageDown choose the row', async () => {
    for (const [keys, id] of [[['Tab'], 'b'], [['Shift+Tab'], 'c'], [['PageDown'], 'c'], [['PageDown', 'PageUp', 'Tab'], 'b']] as const) {
      ran = [];
      arrive();
      await open({ initialQuery: 'tema', initialKeys: [...keys, 'Enter'] });
      expect(ran, keys.join()).toEqual([id]);
    }
  });

  it('moves alone, and the command line, do not wait', async () => {
    await open({ initialQuery: 'tema', initialKeys: ['Tab'] });
    expect(document.querySelector('[aria-selected="true"]')?.textContent).toContain('tema b');
    onclose();
    const onex = vi.fn(() => true);
    await open({ initialQuery: 'zen', initialKeys: ['Enter'], commandMode: true, onex });
    expect(onex).toHaveBeenCalledWith('zen');
  });

  it('Esc or other text while it waits: nothing runs', async () => {
    await open({ initialQuery: 'tema', initialKeys: ['Enter'] });
    input()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(onclose).toHaveBeenCalledOnce();
    arrive();
    await settle();
    settings.wait = new Promise((r) => (arrive = r));
    await open({ initialQuery: 'tema', initialKeys: ['Enter'] });
    input()!.value = 'tema b';
    input()!.dispatchEvent(new Event('input', { bubbles: true }));
    arrive();
    await settle();
    expect(ran).toEqual([]);
    expect(input()).not.toBeNull();
  });

  it('settings that take too long: nothing runs by itself and Enter works again', async () => {
    vi.useFakeTimers();
    await open({ initialQuery: 'tema', initialKeys: ['Tab', 'Enter'] });
    vi.advanceTimersByTime(3000);
    await settle();
    arrive();
    await settle();
    expect(ran).toEqual([]);
    input()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(ran).toEqual(['b']);
  });

  it('an empty command line and an Enter held down run nothing', async () => {
    arrive();
    await open({ initialKeys: ['Enter'], commandMode: true });
    expect(ran).toEqual([]);
    input()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true, cancelable: true }));
    expect(ran).toEqual([]);
  });
});
