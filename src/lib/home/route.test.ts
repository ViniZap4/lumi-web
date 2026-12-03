import { describe, it, expect } from 'vitest';
import { appRoute, launchesHome } from './route.ts';

const base = { authenticated: true, pickerOpen: false, homeOpen: false, hasActive: true };

describe('app routes (SPEC-PARTE2 §2.1)', () => {
  it('signed out → login, whatever else is set', () => {
    expect(appRoute({ ...base, authenticated: false, homeOpen: true, pickerOpen: true })).toBe('login');
  });
  it('the books manager wins over Início and the book', () => {
    expect(appRoute({ ...base, pickerOpen: true, homeOpen: true })).toBe('vaults');
  });
  it('Início when asked for, or with no active book', () => {
    expect(appRoute({ ...base, homeOpen: true })).toBe('home');
    expect(appRoute({ ...base, hasActive: false })).toBe('home');
  });
  it('else the active book', () => {
    expect(appRoute(base)).toBe('vault');
  });
});

describe('launch rule', () => {
  it('opens Início by default on a plain load', () => {
    expect(launchesHome('home', '')).toBe(true);
    expect(launchesHome('home', '#')).toBe(true);
    expect(launchesHome('home', '#/whatever')).toBe(true);
  });
  it('a deep link always opens its target', () => {
    expect(launchesHome('home', '#/b/v1/n/plan')).toBe(false);
    expect(launchesHome('home', '#/b/v1')).toBe(false);
  });
  it('"Última nota aberta" keeps the old behaviour', () => {
    expect(launchesHome('last', '')).toBe(false);
  });
});
