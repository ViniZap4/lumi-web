// @vitest-environment jsdom
// Paced reading end to end over a rendered note (jsdom has no layout, so the
// geometry is stubbed): the pacer, the clock, Space, wpm, the resume
// question, idle (no timer while paused) and the exit.
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderBlocks } from '../markdown.ts';
import { readingUi, reading, type ReadingHost } from './entry.svelte.ts';
import { start } from './session.svelte.ts';
import { positions, localKey } from './positions.ts';
import { getSetting } from '../settings/store.ts';

const MD = '# Título\n\nOlá mundo, isto é um teste. Segunda frase aqui.\n\n- um item\n- dois itens\n\n```js\nconst x = 1;\n```\n\nFim do texto.\n';

function note(): { sc: HTMLElement; body: HTMLElement } {
  document.body.innerHTML = '<div id="sc" style="position:relative"><div class="md-body"></div></div>';
  const sc = document.getElementById('sc')!;
  const body = sc.querySelector<HTMLElement>('.md-body')!;
  body.innerHTML = renderBlocks(MD).map((b) => `<div class="md-b" data-line="${b.line}">${b.html}</div>`).join('');
  return { sc, body };
}

function key(k: string): boolean {
  return reading.key!(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
}

const flashed: string[] = [];
function host(sc: HTMLElement, body: HTMLElement, id = 'n1'): ReadingHost {
  return {
    key: localKey('v1', id),
    body: () => body,
    scroller: () => sc,
    lang: () => 'pt-BR',
    follow: () => {},
    flash: (t) => void flashed.push(t),
    help: () => {},
    hints: () => {},
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] });
  localStorage.clear();
  flashed.length = 0;
  // no layout in jsdom: every range and element is a 60 x 16 box that moves down by call
  let y = 100;
  Range.prototype.getClientRects = () => [{ top: (y += 2), left: 20, width: 60, height: 16, right: 80, bottom: y + 16, x: 20, y } as DOMRect] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => ({ top: y, left: 20, width: 60, height: 16, right: 80, bottom: y + 16, x: 20, y, toJSON() {} }) as DOMRect;
  Element.prototype.getBoundingClientRect = () => ({ top: 80, left: 10, width: 400, height: 300, right: 410, bottom: 380, x: 10, y: 80, toJSON() {} }) as DOMRect;
});
afterEach(async () => {
  if (readingUi.active) reading.exit?.();
  await positions.clearAll();
  vi.useRealTimers();
});

describe('Paced reading', () => {
  it('walks the page at the planned pace, and Space pauses with no timer left', async () => {
    const { sc, body } = note();
    await start(host(sc, body));
    expect(readingUi.active).toBe(true);
    const pacer = sc.querySelector('.lumi-pacer') as HTMLElement;
    expect(pacer).toBeTruthy();
    expect(pacer.hasAttribute('data-on')).toBe(true);
    expect(readingUi.paused).toBe(false);
    expect(readingUi.leftS).toBeGreaterThan(0);

    await vi.advanceTimersByTimeAsync(4000);
    expect(readingUi.progress).toBeGreaterThan(0);
    expect(readingUi.progress).toBeLessThan(1);

    expect(key(' ')).toBe(true);
    expect(readingUi.paused).toBe(true);
    expect(vi.getTimerCount()).toBe(0); // idle: a paused session schedules nothing
    const at = readingUi.progress;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(readingUi.progress).toBe(at);

    expect(key(' ')).toBe(true);
    expect(readingUi.paused).toBe(false);
  });

  it('+ and - change the speed (and the setting); h/l move by sentence', async () => {
    const { sc, body } = note();
    await start(host(sc, body));
    expect(readingUi.wpm).toBe(250);
    key('+');
    expect(readingUi.wpm).toBe(275);
    expect(getSetting('appearance.reading.wpm')).toBe(275);
    key('-');
    key('-');
    expect(readingUi.wpm).toBe(250 - 25);
    key(' ');
    const p0 = readingUi.progress;
    key('l');
    key('l'); // heading, then the first sentence of the paragraph
    expect(readingUi.progress).toBeGreaterThan(p0);
    expect(readingUi.announce.length).toBeGreaterThan(0);
    key('G');
    key('g');
    key('g');
    expect(readingUi.progress).toBe(0);
  });

  it('keys it does not name fall through; digits are modes (no counts)', async () => {
    const { sc, body } = note();
    await start(host(sc, body));
    expect(key('x')).toBe(false);
    expect(key('1')).toBe(true);
    expect(flashed.at(-1)).toMatch(/Ritmo/);
    expect(key('4')).toBe(true);
  });

  it('exit removes the pacer, the legend and the hooks, and saves the place', async () => {
    const { sc, body } = note();
    await start(host(sc, body));
    await vi.advanceTimersByTimeAsync(3000);
    key('Escape');
    expect(readingUi.active).toBe(false);
    expect(sc.querySelector('.lumi-pacer')).toBeNull();
    expect(reading.key).toBeNull();
    await vi.advanceTimersByTimeAsync(0);
  });

  it('asks before resuming, never jumps on its own', async () => {
    const { sc, body } = note();
    await start(host(sc, body));
    await vi.advanceTimersByTimeAsync(5000);
    key(' ');
    reading.exit?.();
    // saved: ids and offsets only
    expect(await positions.load(localKey('v1', 'n1'))).not.toBeNull();

    note();
    const n2 = note();
    await start(host(n2.sc, n2.body));
    expect(readingUi.resumeAgo).toMatch(/Continuar de onde parou/);
    expect(readingUi.paused).toBe(true);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(readingUi.progress).toBe(0); // it waited
    expect(key('Enter')).toBe(true);
    expect(readingUi.resumeAgo).toBeNull();
    expect(readingUi.progress).toBeGreaterThan(0);
  });

  it('a note with no running text says so', async () => {
    document.body.innerHTML = '<div id="sc"><div class="md-body"></div></div>';
    const sc = document.getElementById('sc')!;
    await start(host(sc, sc.querySelector('.md-body')!));
    expect(readingUi.active).toBe(false);
  });
});
