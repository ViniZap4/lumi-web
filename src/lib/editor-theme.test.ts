import { describe, expect, it } from 'vitest';
import { EDITOR_THEME } from './editor-theme.ts';

describe('the editor column', () => {
  // jsdom has no layout: this only guards the rule. Without it a wide table
  // widened every line of the note past the edge of a split pane.
  it('may be narrower than its widest block', () => {
    expect(EDITOR_THEME['.cm-content'].minWidth).toBe('0');
  });
});
