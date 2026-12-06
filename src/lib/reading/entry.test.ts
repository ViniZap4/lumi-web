// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { READING_LEADER, readingEnabled } from './entry.svelte.ts';
import { setSetting, getSetting } from '../settings/store.ts';

describe('reading gate (SPEC-LEITURA §14)', () => {
  beforeEach(() => localStorage.clear());

  it('is off by default and follows the hidden setting', () => {
    expect(readingEnabled()).toBe(false);
    expect(getSetting('appearance.reading.enabled')).toBe(false);
    expect(setSetting('appearance.reading.enabled', true)).toBe(true);
    expect(readingEnabled()).toBe(true);
  });

  it('survives a corrupt settings blob', () => {
    localStorage.setItem('lumi.v2.settings', '{nope');
    expect(readingEnabled()).toBe(false);
  });

  it('Space v r', () => expect(READING_LEADER).toBe('vr'));
});
