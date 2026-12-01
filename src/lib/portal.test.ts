// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { portal } from './portal.ts';

describe('portal', () => {
  it('moves into the target, back home when it goes away, and cleans up', () => {
    const home = document.createElement('div');
    const node = document.createElement('header');
    home.appendChild(node);
    const dest = document.createElement('div');
    dest.id = 'slot';
    document.body.append(home, dest);

    const a = portal(node, '#slot');
    expect(node.parentNode).toBe(dest);
    expect(node.hasAttribute('data-portaled')).toBe(true);

    a.update(null);
    expect(node.parentNode).toBe(home);
    expect(node.hasAttribute('data-portaled')).toBe(false);

    a.update(dest);
    expect(node.parentNode).toBe(dest);
    a.destroy();
    expect(dest.contains(node)).toBe(false);
    expect(home.childNodes.length).toBe(0);
    home.remove();
    dest.remove();
  });
});
