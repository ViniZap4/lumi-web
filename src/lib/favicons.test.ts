// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { faviconHost, setLinkFavicons, hydrateFavicons } from './favicons.ts';
import { fillFavicons, faviconURL, clearFaviconCache } from './favicons-load.ts';
import { renderMarkdown } from './markdown.ts';
import { setFileHost } from './attachments/host.ts';
import { DATE_ICON_PATH, DATE_ICON_SF, dateIconSVG } from './date-icons.ts';

const html = (md: string) => {
  const r = renderMarkdown(md) as unknown;
  return typeof r === 'string' ? r : (r as { html: string }).html;
};
const dom = (s: string) => {
  const d = document.createElement('div');
  d.innerHTML = s;
  return d;
};

describe('faviconHost', () => {
  it('keeps public http(s) hostnames, lowercased, without port or trailing dot', () => {
    expect(faviconHost('https://GitHub.com/a/b?q=1#x')).toBe('github.com');
    expect(faviconHost('http://news.ycombinator.com:8080/')).toBe('news.ycombinator.com');
    expect(faviconHost('https://example.org./')).toBe('example.org');
    expect(faviconHost('https://bücher.de/')).toBe('xn--bcher-kva.de');
  });
  it('refuses everything that is not a public DNS name', () => {
    for (const u of ['mailto:a@b.c', 'ftp://x.org', 'notes/a.md', '#h', 'javascript:alert(1)', 'https://localhost/', 'https://10.0.0.1/', 'http://[::1]/', 'https://192.168.1.1:443/', 'https://0x7f.0.0.1/', 'https://2130706433/', '', null]) {
      expect(faviconHost(u as string)).toBeNull();
    }
  });
});

describe('renderer marks external links', () => {
  it('adds data-fav to http(s) links with text', () => {
    const d = dom(html('See [docs](https://svelte.dev/docs) and <https://lumi.example.com> and https://bare.example.net/x'));
    const favs = Array.from(d.querySelectorAll('a[data-fav]')).map((a) => a.getAttribute('data-fav'));
    expect(favs).toEqual(['svelte.dev', 'lumi.example.com', 'bare.example.net']);
  });
  it('never on note links, code, image-only links, or IP hosts', () => {
    const d = dom(html('[[Nota]] [rel](a/b.md) `https://in.code.com` [![x](a.png)](https://img.example.com) [ip](http://10.1.1.1/)\n\n```\nhttps://block.example.com\n```'));
    expect(d.querySelectorAll('[data-fav]').length).toBe(0);
  });
  it('drops data-fav / data-fav-state written by the note', () => {
    const d = dom(html('<a href="mailto:x@y.z" data-fav="evil.com" data-fav-state="ok">m</a> <a href="https://ok.example.com" data-fav="evil.com">o</a>'));
    const as = d.querySelectorAll('a');
    expect(as[0].hasAttribute('data-fav')).toBe(false);
    expect(as[0].hasAttribute('data-fav-state')).toBe(false);
    expect(as[1].getAttribute('data-fav')).toBe('ok.example.com');
  });
});

describe('favicon loader', () => {
  beforeEach(() => {
    clearFaviconCache();
    setLinkFavicons(true);
    let n = 0;
    globalThis.URL.createObjectURL = vi.fn(() => `blob:fav-${++n}`);
    globalThis.URL.revokeObjectURL = vi.fn();
  });

  it('fills icons through the injected fetch, once per host', async () => {
    const fetchIcon = vi.fn(async (_v: string, host: string) =>
      host === 'none.example.com' ? new Response('{}', { status: 404 }) : new Response(new Uint8Array([137, 80, 78, 71]), { status: 200, headers: { 'Content-Type': 'image/png' } }));
    const root = dom('<a data-fav="a.example.com">a</a><a data-fav="a.example.com">a2</a><a data-fav="none.example.com">n</a>');
    await fillFavicons(root, 'v1', fetchIcon);
    const [a, a2, n] = Array.from(root.querySelectorAll<HTMLElement>('a'));
    expect(a.dataset.favState).toBe('ok');
    expect(a.style.getPropertyValue('--fav')).toContain('blob:fav-');
    expect(a2.dataset.favState).toBe('ok');
    expect(n.dataset.favState).toBe('none');
    expect(fetchIcon).toHaveBeenCalledTimes(2);
    expect(fetchIcon.mock.calls.map((c) => c[1]).sort()).toEqual(['a.example.com', 'none.example.com']);
  });

  it('refuses non-image responses (an SVG never becomes a blob)', async () => {
    const fetchIcon = vi.fn(async () => new Response('<svg/>', { status: 200, headers: { 'Content-Type': 'image/svg+xml' } }));
    expect(await faviconURL('v1', 's.example.com', fetchIcon)).toBeNull();
  });

  it('pauses after a 429 instead of retrying in a storm', async () => {
    const fetchIcon = vi.fn(async () => new Response('{}', { status: 429, headers: { 'Retry-After': '30' } }));
    expect(await faviconURL('v1', 'r1.example.com', fetchIcon)).toBeNull();
    expect(await faviconURL('v1', 'r2.example.com', fetchIcon)).toBeNull();
    expect(fetchIcon).toHaveBeenCalledTimes(1);
  });

  it('with the setting off, or without an open book, nothing is fetched', async () => {
    setFileHost(null);
    const root = dom('<a data-fav="x.example.com">x</a>');
    hydrateFavicons(root);
    setFileHost({ vaultID: () => 'v1', notePath: () => '' });
    setLinkFavicons(false);
    hydrateFavicons(root);
    await new Promise((r) => setTimeout(r, 20));
    expect(root.querySelector('a')!.hasAttribute('data-fav-state')).toBe(false);
    expect(document.documentElement.hasAttribute('data-no-favicons')).toBe(true);
    setLinkFavicons(true);
    setFileHost(null);
  });
});

describe('dates icon set', () => {
  it('every glyph has an SF Symbol and renders as a currentColor stroke', () => {
    expect(Object.keys(DATE_ICON_SF).sort()).toEqual(Object.keys(DATE_ICON_PATH).sort());
    const svg = dateIconSVG('repeat', 12);
    expect(svg).toContain('stroke="currentColor"');
    expect(svg).toContain('width="12"');
    expect(svg).not.toMatch(/\p{Extended_Pictographic}/u);
  });
});
