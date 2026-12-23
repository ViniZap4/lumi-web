// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { HoverIntent, HOVER_DELAY_MS, HOVER_HIDE_MS, inTriangle, inGap, inSafeZone } from './hover-preview.ts';
import { previewExcerpt, updatedLabel } from './hover-excerpt.ts';
import { stripFrontmatter } from '@lumi/lfm/frontmatter';
import { renderBlocks, blocksToHTML } from './markdown.ts';

describe('hover timing', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('shows after ~350 ms of hovering, not before', () => {
    const show = vi.fn();
    const h = new HoverIntent<string>(show, () => {});
    h.enter('a', 'a');
    vi.advanceTimersByTime(HOVER_DELAY_MS - 1);
    expect(show).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(show).toHaveBeenCalledWith('a', false);
    expect(HOVER_DELAY_MS).toBe(350);
  });

  it('passing over a link quickly never shows a card', () => {
    const show = vi.fn();
    const h = new HoverIntent<string>(show, () => {});
    h.enter('a', 'a');
    vi.advanceTimersByTime(200);
    h.leave();
    vi.advanceTimersByTime(1000);
    expect(show).not.toHaveBeenCalled();
  });

  it('moving to another link restarts the delay', () => {
    const show = vi.fn();
    const h = new HoverIntent<string>(show, () => {});
    h.enter('a', 'a');
    vi.advanceTimersByTime(300);
    h.enter('b', 'b');
    vi.advanceTimersByTime(300);
    expect(show).not.toHaveBeenCalled();
    vi.advanceTimersByTime(50);
    expect(show).toHaveBeenCalledWith('b', false);
  });

  it('leaving hides after a grace; moving onto the card keeps it', () => {
    const hide = vi.fn();
    const h = new HoverIntent<string>(() => {}, hide);
    h.enter('a', 'a');
    vi.advanceTimersByTime(HOVER_DELAY_MS);
    h.leave();
    vi.advanceTimersByTime(HOVER_HIDE_MS / 2);
    h.enterCard(); // pointer reached the card
    vi.advanceTimersByTime(2000);
    expect(hide).not.toHaveBeenCalled();
    h.leaveCard();
    vi.advanceTimersByTime(HOVER_HIDE_MS);
    expect(hide).toHaveBeenCalledTimes(1);
  });

  it('K shows immediately; re-entering the shown link does not re-show', () => {
    const show = vi.fn();
    const h = new HoverIntent<string>(show, () => {});
    h.showNow('a', 'a');
    expect(show).toHaveBeenCalledTimes(1);
    h.enter('a', 'a');
    vi.advanceTimersByTime(1000);
    expect(show).toHaveBeenCalledTimes(1);
  });

  it('grace is 300 ms; extend() restarts it while the pointer heads for the card', () => {
    expect(HOVER_HIDE_MS).toBe(300);
    const hide = vi.fn();
    const h = new HoverIntent<string>(() => {}, hide);
    h.extend(); // nothing shown, nothing pending: no-op
    h.enter('a', 'a');
    vi.advanceTimersByTime(HOVER_DELAY_MS);
    h.leave();
    expect(h.hiding).toBe(true);
    for (let i = 0; i < 5; i++) {
      vi.advanceTimersByTime(250);
      h.extend(); // still in the safe zone
    }
    expect(hide).not.toHaveBeenCalled();
    vi.advanceTimersByTime(HOVER_HIDE_MS);
    expect(hide).toHaveBeenCalledTimes(1);
    expect(h.hiding).toBe(false);
  });

  it('extend() does not revive a card that is not hiding', () => {
    const hide = vi.fn();
    const h = new HoverIntent<string>(() => {}, hide);
    h.showNow('a', 'a');
    h.extend();
    vi.advanceTimersByTime(5000);
    expect(hide).not.toHaveBeenCalled();
  });

  it('cancel drops pending timers (unmount)', () => {
    const show = vi.fn();
    const h = new HoverIntent<string>(show, () => {});
    h.enter('a', 'a');
    h.cancel();
    vi.advanceTimersByTime(1000);
    expect(show).not.toHaveBeenCalled();
  });
});

describe('preview excerpt', () => {
  it('drops frontmatter and keeps the first lines', () => {
    const body = '---\ntitle: x\n---\n\n' + Array.from({ length: 60 }, (_, i) => `line ${i}`).join('\n');
    const ex = previewExcerpt(body, 40);
    expect(ex.truncated).toBe(true);
    expect(ex.text.split('\n')).toHaveLength(40);
    expect(ex.text.startsWith('line 0')).toBe(true);
    expect(stripFrontmatter('no front\n---\n')).toBe('no front\n---\n');
  });

  it('closes a code fence left open at the cut', () => {
    const body = 'intro\n```js\n' + Array.from({ length: 50 }, () => 'x()').join('\n') + '\n```\nafter';
    const ex = previewExcerpt(body, 10);
    expect(ex.text.endsWith('```')).toBe(true);
    const html = blocksToHTML(renderBlocks(ex.text));
    expect(html).toContain('<pre');
  });

  it('renders through the shared sanitizer (no script, no javascript: links, no handlers)', () => {
    const ex = previewExcerpt('# Hi\n<script>alert(1)</script>\n<img src=x onerror="alert(1)">\n[bad](javascript:alert(1)) <a href="javascript:alert(2)">x</a>\n<iframe src="https://evil.example"></iframe>');
    const html = blocksToHTML(renderBlocks(ex.text));
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/onerror/i);
    expect(html).not.toMatch(/href="javascript:/i);
    expect(blocksToHTML(renderBlocks("[bad](javascript:alert(1))"))).not.toMatch(/href="javascript:/i);
    expect(html).not.toContain('evil.example');
  });
});

describe('updated label', () => {
  const now = Date.parse('2026-11-24T12:00:00Z');
  it('is relative, then a date', () => {
    expect(updatedLabel('2026-11-24T11:59:50Z', now)).toBe('agora');
    expect(updatedLabel('2026-11-24T11:30:00Z', now)).toBe('há 30 min');
    expect(updatedLabel('2026-11-24T09:00:00Z', now)).toBe('há 3 h');
    expect(updatedLabel('2026-11-21T12:00:00Z', now)).toBe('há 3 dias');
    expect(updatedLabel('2026-01-01T12:00:00Z', now)).toBe('1 jan');
    expect(updatedLabel('garbage', now)).toBe('');
  });
});

describe('safe zone (link → card)', () => {
  const link = { left: 100, top: 100, right: 180, bottom: 118 };
  const below = { left: 84, top: 126, right: 504, bottom: 486 };
  const above = { left: 84, top: 0, right: 504, bottom: 92 };

  it('triangle containment', () => {
    const a = { x: 0, y: 0 }, b = { x: 10, y: 0 }, c = { x: 0, y: 10 };
    expect(inTriangle({ x: 2, y: 2 }, a, b, c)).toBe(true);
    expect(inTriangle({ x: 0, y: 0 }, a, b, c)).toBe(true);
    expect(inTriangle({ x: 8, y: 8 }, a, b, c)).toBe(false);
  });

  it('the gap between link and card is safe, above or below', () => {
    expect(inGap({ x: 140, y: 122 }, link, below)).toBe(true);
    expect(inGap({ x: 500, y: 122 }, link, below)).toBe(true);
    expect(inGap({ x: 140, y: 96 }, link, above)).toBe(true);
    expect(inGap({ x: 700, y: 122 }, link, below)).toBe(false);
    expect(inGap({ x: 140, y: 200 }, link, below)).toBe(false);
  });

  it('a diagonal path from the exit point to the far corner stays safe; moving away does not', () => {
    const origin = { x: 170, y: 116 };
    // Heading down-right toward the card's top-right corner.
    for (let t = 0.1; t < 1; t += 0.2) {
      const p = { x: origin.x + (500 - origin.x) * t, y: origin.y + (126 - origin.y) * t };
      expect(inSafeZone(p, origin, link, below)).toBe(true);
    }
    // Back up and away (above the link, off to the side).
    expect(inSafeZone({ x: 400, y: 60 }, origin, link, below)).toBe(false);
    expect(inSafeZone({ x: 900, y: 120 }, origin, link, below)).toBe(false);
  });

  it('works when the card opens above the link', () => {
    const origin = { x: 110, y: 101 };
    expect(inSafeZone({ x: 300, y: 95 }, origin, link, above)).toBe(true);
    expect(inSafeZone({ x: 300, y: 200 }, origin, link, above)).toBe(false);
  });
});
