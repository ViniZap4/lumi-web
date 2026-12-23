// @vitest-environment jsdom
// LUMI-406: where a collaborator's name tag goes, and that it is no part of
// the text. The numbers are those of a pane 600 × 400 at 0,0.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { PeerTags, placeTag, tagOf, type Rect } from './peer-tags.ts';

const PANE: Rect = { left: 0, top: 0, right: 600, bottom: 400 };
const SIZE = { width: 160, height: 18 };
const caret = (left: number, top: number, height = 26): Rect => ({ left, top, right: left + 2, bottom: top + height });
const row = (top: number, height = 26): Rect => ({ left: -Infinity, right: Infinity, top: top + 3, bottom: top + height - 3 });
const at = (c: Rect, avoid: Rect[] = [], size = SIZE, pane = PANE) => placeTag(c, size, pane, avoid);

describe('placeTag', () => {
  it('a heading: right above the caret, at its left', () => {
    expect(at(caret(100, 200, 40))).toEqual({ box: { left: 100, top: 184, right: 260, bottom: 202 }, below: false, aside: false });
  });
  it('the first visible line, of the note or of a scrolled pane: below', () => {
    expect(at(caret(100, 5))).toMatchObject({ box: { top: 34 }, below: true });
    expect(at(caret(100, 105), [], SIZE, { ...PANE, top: 100 })).toMatchObject({ below: true });
  });
  it('the right edge: pushed in, whole', () => {
    expect(at(caret(590, 200))).toMatchObject({ box: { left: 436, right: 596 }, aside: true });
  });
  it('a name as wide as a narrow pane stays inside it', () => {
    expect(at(caret(90, 200), [], { width: 112, height: 18 }, { ...PANE, right: 120 })!.box).toMatchObject({ left: 4, right: 116 });
  });
  it('never over the line being typed on: the other side of the caret', () => {
    expect(at(caret(20, 226), [row(200)])).toMatchObject({ below: true });
    expect(at(caret(20, 200), [row(200)])).toMatchObject({ below: false }); // the same line
    expect(at(caret(20, 174), [row(200)])).toMatchObject({ below: false });
  });
  it('two people in one place: one above, one below, a third not at all', () => {
    const a = at(caret(20, 200))!;
    const b = at(caret(20, 200), [a.box])!;
    expect([a.below, b.below, at(caret(20, 200), [a.box, b.box])]).toEqual([false, true, null]);
  });
  it('a caret that is scrolled away has none', () => {
    for (const c of [caret(20, -40), caret(20, 401), caret(-30, 200), caret(700, 200)]) expect(at(c)).toBeNull();
  });
});

describe('PeerTags', () => {
  let view: EditorView;
  let tags: PeerTags;
  const els = () => [...view.scrollDOM.querySelectorAll<HTMLElement>('.cm-peer-tag')].map((e) => e.textContent);
  beforeEach(() => {
    vi.useFakeTimers();
    view = new EditorView({ state: EditorState.create({ doc: 'abc' }), parent: document.body });
    tags = new PeerTags(view);
  });
  afterEach(() => {
    tags.destroy();
    view.destroy();
    vi.useRealTimers();
  });
  const ANA = { name: 'Ana', color: '#9ece6a' };

  it('is outside the text, so the text is not laid out or painted for it', () => {
    tags.set(new Map([[7, ANA]]), new Set([7]), null);
    expect([els(), view.contentDOM.textContent, tagOf(view, '7')?.textContent]).toEqual([['Ana'], 'abc', 'Ana']);
  });
  it('fades, then goes; one that comes back meanwhile stays', () => {
    tags.set(new Map([[7, ANA]]), new Set([7]), null);
    tags.set(new Map(), new Set([7]), null);
    expect(els()).toEqual(['Ana']);
    tags.set(new Map([[7, ANA]]), new Set([7]), null);
    vi.advanceTimersByTime(1000);
    expect(els()).toEqual(['Ana']);
    tags.set(new Map(), new Set([7]), null);
    vi.advanceTimersByTime(1000);
    expect(els()).toEqual([]);
  });
  it('a peer that left takes it at once; so does the editor', () => {
    tags.set(new Map([[7, ANA], [8, { ...ANA, name: 'Bia' }]]), new Set([7, 8]), null);
    tags.set(new Map([[8, { ...ANA, name: 'Bia' }]]), new Set([8]), null);
    expect(els()).toEqual(['Bia']);
    tags.destroy();
    expect(view.scrollDOM.querySelector('.cm-peer-tags')).toBeNull();
  });
  it('a peer whose caret is not drawn (inside a table or a fold) shows no tag', () => {
    tags.set(new Map([[7, ANA]]), new Set([7]), null);
    tags.place();
    (view as unknown as { measure(): void }).measure();
    expect(tagOf(view, '7')!.classList.contains('on')).toBe(false);
  });
});
