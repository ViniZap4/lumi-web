// @vitest-environment jsdom
//
// External links on issues (SPEC-PROJECTS §3.4, LUMI-345): chips carry the kind and label, open with no opener and no
// referrer, an item that breaks the rules is inert text, and the paste box hands its fields to the writer.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import IssueLinks from './IssueLinks.svelte';
import { issueLinkRows, linkItemURL } from '../../lib/ops/issue-links.ts';

let app: ReturnType<typeof mount> | null = null;
afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

const STORED = [
  'https://forge.example/acme/app/pull/12',
  '[Build log](https://ci.example/runs/981)',
  'http://insecure.example/x',
  'javascript:alert(1)',
];

describe('issue links: reading', () => {
  it('derives each view and keeps the rule-breaking items as raw text', () => {
    const rows = issueLinkRows(STORED);
    expect(rows.map((r) => r.link?.kind ?? null)).toEqual(['pr', 'url', null, null]);
    expect(rows[0].link?.label).toBe('acme/app#12');
    expect(rows[1].link?.label).toBe('Build log');
    expect(issueLinkRows('https://forge.example/a/b.git')[0].link?.kind).toBe('repo');
    expect(issueLinkRows({ url: 'https://x.example/' })).toEqual([]);
    expect(linkItemURL('[t](http://a b)')).toBe('http://a b');
  });
});

describe('IssueLinks', () => {
  it('renders chips with no opener, no referrer, and inert text for invalid items', () => {
    app = mount(IssueLinks, { target: document.body, props: { rows: issueLinkRows(STORED), panelRows: true } });
    flushSync();
    const chips = [...document.querySelectorAll<HTMLAnchorElement>('a[data-testid="issue-link"]')];
    expect(chips).toHaveLength(2);
    for (const a of chips) {
      expect(a.target).toBe('_blank');
      expect(a.rel).toBe('noopener noreferrer');
      expect(a.getAttribute('referrerpolicy')).toBe('no-referrer');
      expect(a.href.startsWith('https://')).toBe(true);
    }
    expect(chips[0].getAttribute('aria-label')).toBe('Pull request, acme/app#12');
    expect(chips[0].dataset.prowId).toBe('link:0');
    const bad = [...document.querySelectorAll('[data-testid="issue-link-bad"]')];
    expect(bad.map((b) => b.textContent)).toEqual(['http://insecure.example/x', 'javascript:alert(1)']);
    expect(document.querySelectorAll('a[href^="javascript"], a[href^="http:"]')).toHaveLength(0);
  });

  it('the paste box sends url and title on Enter, shows the refusal line, and Esc cancels', async () => {
    const onsubmit = vi.fn(async () => 'Só links https');
    const oncancel = vi.fn();
    app = mount(IssueLinks, { target: document.body, props: { rows: [], box: { mode: 'add' }, onsubmit, oncancel } });
    flushSync();
    await tick();
    const url = document.querySelector<HTMLInputElement>('[data-testid="issue-link-url"]')!;
    expect(document.activeElement).toBe(url);
    url.value = 'http://x.example';
    url.dispatchEvent(new Event('input', { bubbles: true }));
    url.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await tick();
    await tick();
    expect(onsubmit).toHaveBeenCalledWith('http://x.example', undefined);
    expect(document.querySelector('[data-testid="issue-link-error"]')!.textContent).toBe('Só links https');
    url.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(oncancel).toHaveBeenCalled();
  });

  it('the title box keeps the url fixed and focuses the title', async () => {
    app = mount(IssueLinks, { target: document.body, props: { rows: issueLinkRows(STORED), box: { mode: 'title', url: 'https://ci.example/runs/981', title: 'Build log' } } });
    flushSync();
    await tick();
    const url = document.querySelector<HTMLInputElement>('[data-testid="issue-link-url"]')!;
    expect(url.readOnly).toBe(true);
    expect(document.activeElement).toBe(document.querySelector('[data-testid="issue-link-title"]'));
  });
});
