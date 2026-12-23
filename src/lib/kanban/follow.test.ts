import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { yLiveText } from '../live-text-y.ts';
import { followCard, mergeText } from './follow.ts';

const TEXT = '- [ ] a\n- [ ] b\n';

describe('followCard', () => {
  function two() {
    const mine = new Y.Doc();
    mine.getText('t').insert(0, TEXT);
    const theirs = new Y.Doc();
    Y.applyUpdate(theirs, Y.encodeStateAsUpdate(mine));
    return { doc: yLiveText(mine.getText('t')), theirs: theirs.getText('t'), sync: () => Y.applyUpdate(mine, Y.encodeStateAsUpdate(theirs)) };
  }
  it('stays on the card while a peer changes its text or what is above it', () => {
    const { doc, theirs, sync } = two();
    const at = followCard(doc, 8);
    theirs.insert(0, '- [ ] new\n');
    theirs.insert(theirs.toString().indexOf('b'), 'better ');
    sync();
    expect(doc.read().slice(at()!)).toBe('- [ ] better b\n');
  });
  it('TestFollowCard_GoneIsNotTheNextCard: a card a peer took away is gone, not the one after it', () => {
    const { doc, theirs, sync } = two();
    const lone = doc.anchor(0);
    const at = followCard(doc, 0);
    theirs.delete(0, 8);
    sync();
    expect(lone()).toBe(0); // where the next card starts now
    expect(at()).toBeNull();
  });
});

describe('mergeText', () => {
  it('keeps what both changed when they changed different places', () => {
    expect(mergeText('call Ana today', 'call Ana and Rui today', 'please call Ana today')).toBe('please call Ana and Rui today');
    expect(mergeText('a', 'a', 'b')).toBe('b');
    expect(mergeText('a', 'b', 'a')).toBe('b');
  });
  it('says so when it was the same place', () => {
    expect(mergeText('call Ana', 'call Rui', 'call Bia')).toBeNull();
  });
});
