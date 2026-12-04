// "No dead ends" (SPEC-PARTE2 §2, HOME2): every path that used to leave
// an open book blank now ends with the floating explorer up. Each test
// replays the shell snapshots one path goes through (same cases as the
// Mac's EmptyBookTests).

import { describe, it, expect } from 'vitest';
import { EmptyBookGuard, isEmptyBook, type EmptyBookSnapshot as S, type EmptyBookAction } from './empty-book.ts';

const run = (steps: S[], g = new EmptyBookGuard()): EmptyBookAction[] => steps.map((s) => g.step(s));
const none: EmptyBookAction = { kind: 'none' };
const closed: EmptyBookAction = { kind: 'explore', reason: 'closed' };
const entered: EmptyBookAction = { kind: 'explore', reason: 'entered' };

const note: S = { bookID: 'ex', noteOpen: true };
const blank: S = { bookID: 'ex' };
const explorer: S = { bookID: 'ex', explorerShown: true };

describe('empty book guard', () => {
  it('empty means an open, reachable book with nothing in view', () => {
    expect(isEmptyBook(blank)).toBe(true);
    expect(isEmptyBook({ bookID: null })).toBe(false);
    expect(isEmptyBook({ bookID: 'ex', inicio: true })).toBe(false);
    expect(isEmptyBook(note)).toBe(false);
    expect(isEmptyBook({ bookID: 'ex', available: false })).toBe(false);
    expect(isEmptyBook(explorer)).toBe(true);
  });

  it('closing the last note or pane (q, Ctrl-w q, :q) brings the explorer up on it', () => {
    const g = new EmptyBookGuard();
    expect(run([note, blank], g)).toEqual([none, closed]);
    expect(g.step(explorer)).toEqual(none);
    expect(g.isPending).toBe(false);
  });

  it('Esc on the explorer leaves the quiet backdrop: it never bounces back open', () => {
    expect(run([note, blank, explorer, blank, blank])).toEqual([none, closed, none, none, none]);
  });

  it("opening a book on nothing explores; the book's own opening wins when it opened the explorer", () => {
    expect(run([{ bookID: null }, blank])).toEqual([none, entered]);
    expect(run([blank])).toEqual([entered]);
    expect(run([{ bookID: null }, explorer])).toEqual([none, none]);
    expect(run([{ bookID: 'a', noteOpen: true }, { bookID: 'b' }])).toEqual([none, entered]);
  });

  it('deep link / Início item / cross-book hand-off whose note is gone: explores the book', () => {
    expect(run([{ bookID: 'ex', inicio: true }, blank])).toEqual([none, entered]);
    expect(run([{ bookID: 'other', noteOpen: true }, blank])).toEqual([none, entered]);
  });

  it('a server book whose list is still loading waits, then explores once it is in', () => {
    const g = new EmptyBookGuard();
    const loading: S = { bookID: 'srv', loading: true };
    expect(g.step({ bookID: null })).toEqual(none);
    expect(g.step(loading)).toEqual(none);
    expect(g.isPending).toBe(true);
    expect(g.step(loading)).toEqual(none);
    expect(g.step({ bookID: 'srv' })).toEqual(entered);
    // Loaded into its last note instead: nothing to do.
    const h = new EmptyBookGuard();
    h.step(loading);
    expect(h.step({ bookID: 'srv', noteOpen: true })).toEqual(none);
    expect(h.isPending).toBe(false);
  });

  it('a book that becomes reachable counts as entering it', () => {
    expect(run([{ bookID: 'srv', available: false }, { bookID: 'srv' }])).toEqual([none, entered]);
  });

  it('a modal (palette, help, a dialog) defers the explorer until it closes', () => {
    const g = new EmptyBookGuard();
    g.step(note);
    expect(g.step({ bookID: 'ex', modal: true })).toEqual(none);
    expect(g.isPending).toBe(true);
    expect(g.step(blank)).toEqual(closed);
  });

  it('Início and no book are never blank; leaving a pending arrival for Início drops it', () => {
    expect(run([{ bookID: 'ex', inicio: true }, { bookID: null }, { bookID: 'ex', inicio: true }])).toEqual([none, none, none]);
    const g = new EmptyBookGuard();
    g.step({ bookID: 'srv', loading: true });
    g.step({ bookID: 'srv', inicio: true });
    expect(g.isPending).toBe(false);
  });
});
