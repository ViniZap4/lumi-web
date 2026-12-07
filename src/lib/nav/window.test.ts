// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { initWindowRole, layoutStore, newWindowUrl, resetWindowRole, windowParam } from './window.ts';
import { parseDeepLink } from '../deeplink.ts';

beforeEach(() => {
  resetWindowRole();
  sessionStorage.clear();
});

describe('windows (SPEC-NAVEGACAO §5.3)', () => {
  it('a new-window deep link is secondary and skips the saved layout', () => {
    expect(initWindowRole('#/home?window=new')).toBe('secondary');
    expect(layoutStore()).toBe(sessionStorage);
  });
  it('a reload of that tab stays secondary', () => {
    initWindowRole('#/home?window=new');
    resetWindowRole();
    expect(initWindowRole('')).toBe('secondary');
  });
  it('the first tab is primary and owns the layout', () => {
    expect(initWindowRole('#/b/v/n/x')).toBe('primary');
    expect(layoutStore()).toBe(localStorage);
  });
  it('builds plain deep links', () => {
    expect(newWindowUrl({}, 'http://h/')).toBe('http://h/#/home?window=new');
    const u = newWindowUrl({ vault: 'v1', note: 'n 1', view: 'issues' }, 'http://h/');
    expect(u).toBe('http://h/#/b/v1/n/n%201?view=issues&window=new');
    const hash = u.slice(u.indexOf('#'));
    expect(parseDeepLink(hash)).toEqual({ vault: 'v1', note: 'n 1', view: 'issues' });
    expect(windowParam(hash)).toBe('new');
    expect(windowParam('#/b/v1?window=<script>')).toBeNull();
  });
});
