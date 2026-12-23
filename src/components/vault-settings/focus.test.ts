// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { nearestTo, takeFocus } from './focus.ts';

describe('where the focus goes when its control is gone', () => {
  afterEach(() => (document.body.innerHTML = ''));
  const el = (sel: string) => document.querySelector<HTMLElement>(sel)!;
  const path = (from: HTMLElement): HTMLElement[] => {
    const out: HTMLElement[] = [];
    for (let e: HTMLElement | null = from; e && e !== document.body; e = e.parentElement) out.push(e);
    return out;
  };
  const page = (): void => {
    document.body.innerHTML = '<div id="panel"><div id="bar"><button id="new">Novo</button><form><input></form></div><ul><li class="row" id="r0"><button>x</button></li><li class="row" id="r1"><button>x</button></li><li class="row" id="r2"></li></ul></div>';
  };
  it('its row; a row gone: the one that took its place; a form gone: the button beside it', () => {
    page();
    let p = path(el('#r1 button'));
    el('#r1 button').remove();
    expect(nearestTo(p, 1, el('#panel'))).toBe(el('#r1'));
    page();
    p = path(el('#r1 button'));
    el('#r1').remove();
    expect(nearestTo(p, 1, el('#panel'))).toBe(el('#r2'));
    page();
    p = path(el('form input'));
    el('form').remove();
    expect(nearestTo(p, 0, el('#panel'))).toBe(el('#new'));
  });
  it('nothing near: null, never the first control of the whole page', () => {
    page();
    const p = path(el('#r1 button'));
    el('ul').remove();
    expect(nearestTo(p, 1, el('#panel'))).toBeNull();
  });
  it('selects what it focuses when asked', () => {
    document.body.innerHTML = '<input value="abc">';
    const i = el('input') as HTMLInputElement;
    takeFocus(i, true);
    expect([i.selectionStart, i.selectionEnd]).toEqual([0, 3]);
  });
});
