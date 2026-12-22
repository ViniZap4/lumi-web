// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { flushSync, mount, unmount } from 'svelte';
import CanvasView from '../components/canvas/CanvasView.svelte';
import { accounts } from './accounts.svelte.ts';
import { filesIn } from './attachments/action.ts';
import { books } from './books.svelte.ts';
import { faviconHost, setLinkFavicons, hydrateFavicons, linkFollowed, watchFollowed } from './favicons.ts';
import { FOLLOWED_KEY, RECENTS_KEY } from './account-traces.ts';
import { FOLLOWED_CAP, followedHosts, rememberFollowed } from './favicons-followed.ts';
import { forgetAccount, sweepBoot } from './forget-book.ts';
import { memoryLiveText } from './live-text.ts';
import { livePreview } from './live-preview.ts';
import { enhanceRendered } from './rendered-enhance.ts';
import { SyncCoordinator } from './sync.svelte.ts';
import { transcludeIn } from './transclusion/action.ts';
import { Workspace } from '../views/vault/workspace.svelte.ts';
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

const ANA = 'https://a.example#ana';
const signIn = async (who: string, remember: boolean, ...vs: string[]) => {
  await accounts.add({ server_url: 'https://a.example', username: who, user_id: 'u-' + who, display_name: who, added_at: '2026-01-01T00:00:00Z', expires_at: null, remember }, 'tk');
  for (const id of vs) books.addCreated({ id, name: id, slug: id, created_by: who, created_at: '', owner_user_id: who }, 'https://a.example#' + who);
};
const signOut = async () => {
  books.clear();
  for (const a of [...accounts.list]) await accounts.forget(a.key);
  setFileHost(null);
};
const wait = (ms = 40) => new Promise((r) => setTimeout(r, ms));

describe('favicon loader', () => {
  beforeEach(async () => {
    localStorage.clear();
    sessionStorage.clear();
    await signIn('ana', true, 'v1');
    for (const h of ['a.example.com', 'none.example.com']) rememberFollowed('v1', h);
    clearFaviconCache();
    setLinkFavicons(true);
    let n = 0;
    globalThis.URL.createObjectURL = vi.fn(() => `blob:fav-${++n}`);
    globalThis.URL.revokeObjectURL = vi.fn();
  });
  afterEach(signOut);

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

describe('a note never makes the server contact a site', () => {
  let icons: string[] = [];
  /** The same, as sent. */
  let urls: string[] = [];
  let asked: (url: string) => Response | null = () => null;
  let stop = () => {};
  const LINK = '[a](https://note-1.example.com/x) and [b](https://b.example.com/)';
  const shown = (root: ParentNode) => Array.from(root.querySelectorAll<HTMLElement>('[data-fav]')).map((e) => [e.dataset.fav, e.dataset.favState ?? 'globe']);

  beforeEach(async () => {
    localStorage.clear();
    sessionStorage.clear();
    document.body.replaceChildren();
    clearFaviconCache();
    setLinkFavicons(true);
    globalThis.URL.createObjectURL = vi.fn(() => 'blob:fav');
    globalThis.URL.revokeObjectURL = vi.fn();
    vi.spyOn(window, 'open').mockReturnValue(null);
    await signIn('ana', true, 'v1', 'v2');
    await signIn('bia', false, 'v3');
    icons = [];
    urls = [];
    asked = () => null;
    // The real client of each account: only the network is replaced.
    vi.stubGlobal('fetch', vi.fn(async (u: RequestInfo | URL) => {
      const url = String(u instanceof Request ? u.url : u);
      if (url.includes('/api/favicons/')) {
        urls.push(url.split('/api/favicons/')[1]);
        icons.push(urls.at(-1)!.split('?')[0]);
        const no = asked(url);
        if (no) return no;
      }
      return new Response(new Uint8Array([137, 80, 78, 71]), { status: 200, headers: { 'Content-Type': 'image/png' } });
    }));
    setFileHost({ vaultID: () => 'v1', notePath: () => 'n.md' });
    books.installResolver();
    stop = watchFollowed();
  });
  afterEach(async () => {
    stop();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    await signOut();
  });

  const reader = (md: string, vault?: string) => {
    const d = dom(html(md));
    if (vault) d.dataset.lumiVault = vault;
    document.body.append(d);
    enhanceRendered(d, { canToggle: false });
    return d;
  };

  it('opening a note with links sends no icon request; after a click on one, only its icon is asked for', async () => {
    const d = reader(LINK);
    await wait();
    expect(icons).toEqual([]);
    expect(shown(d)).toEqual([['note-1.example.com', 'globe'], ['b.example.com', 'globe']]);
    const a = d.querySelector('a')!;
    a.target = '_blank'; // jsdom cannot navigate
    a.click();
    await vi.waitFor(() => expect(shown(d)).toEqual([['note-1.example.com', 'ok'], ['b.example.com', 'globe']]));
    expect(icons).toEqual(['note-1.example.com']);
    // From then on, in another note of the account as well.
    const other = reader('[c](https://note-1.example.com/y) [d](https://x.note-1.example.com/)', 'v2');
    await vi.waitFor(() => expect(shown(other)).toEqual([['note-1.example.com', 'ok'], ['x.note-1.example.com', 'globe']]));
    expect(new Set(icons)).toEqual(new Set(['note-1.example.com']));
  });

  it('a middle click counts; a right click, or a click one of our handlers took, does not', async () => {
    const d = reader(LINK);
    const [a, b] = Array.from(d.querySelectorAll('a'));
    a.dispatchEvent(new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 2 }));
    b.addEventListener('click', (e) => e.preventDefault(), { once: true });
    b.click();
    await wait();
    expect(icons).toEqual([]);
    a.dispatchEvent(new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 }));
    await vi.waitFor(() => expect(icons).toEqual(['note-1.example.com']));
  });

  it('the editor: drawing asks for nothing, following the link does', async () => {
    const parent = document.body.appendChild(document.createElement('div'));
    const doc = 'first line\n\n' + LINK;
    const view = new EditorView({ parent, state: EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage }), livePreview()] }) });
    await vi.waitFor(() => expect(shown(parent)).toEqual([['note-1.example.com', 'globe'], ['b.example.com', 'globe']]));
    await wait();
    expect(icons).toEqual([]);
    const link = parent.querySelector('[data-lp-href]')!;
    link.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, ctrlKey: true, metaKey: true }));
    expect(window.open).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(icons).toEqual(['note-1.example.com']));
    view.destroy();
  });

  it('the shell: a click it routes, gf / f, and the hover card count', async () => {
    const ws = new Workspace();
    const d = reader(LINK);
    const a = d.querySelector('a')!;
    a.addEventListener('click', (e) => ws.routeClick(a.getAttribute('href')!, e, 'n.md', ws.panes.primaryLeaf));
    await wait();
    expect(icons).toEqual([]);
    a.click();
    await vi.waitFor(() => expect(icons).toEqual(['note-1.example.com']));
    ws.followLink('https://b.example.com/', 'current', 'n.md');
    await vi.waitFor(() => expect(icons).toEqual(['note-1.example.com', 'b.example.com']));
    ws.hover.current = { target: { kind: 'external', url: 'https://c.example.com/' }, leaf: ws.panes.primaryLeaf, vault: 'v1' } as never;
    ws.hover.openFrom('current');
    await vi.waitFor(() => expect(followedHosts('v1').has('c.example.com')).toBe(true));
    expect(window.open).toHaveBeenCalledTimes(3);
  });

  it('cards, embeds and canvas nodes: drawing asks for nothing', async () => {
    for (const run of [(n: HTMLElement) => filesIn(n), (n: HTMLElement) => transcludeIn(n, { host: undefined, self: null, key: 1 })]) {
      const d = document.body.appendChild(dom(html(LINK)));
      run(d);
    }
    await wait();
    expect(icons).toEqual([]);
  });

  it('a canvas link node: the globe until it is opened', async () => {
    const target = document.body.appendChild(document.createElement('div'));
    const doc = memoryLiveText(JSON.stringify({ nodes: [{ id: 'l', type: 'link', url: 'https://canvas.example.com/p', x: 0, y: 0, width: 300, height: 200 }], edges: [] }), true);
    const c = mount(CanvasView, { target, props: { doc, autofocus: false } });
    flushSync();
    await wait();
    expect(shown(target)).toEqual([['canvas.example.com', 'globe']]);
    expect(icons).toEqual([]);
    target.querySelector<HTMLButtonElement>('.cv-link-open')!.click();
    await vi.waitFor(() => expect(icons).toEqual(['canvas.example.com']));
    expect(window.open).toHaveBeenCalledTimes(1);
    await unmount(c);
  });

  it('the list is per account: another one here still sees the globe', async () => {
    linkFollowed('https://b.example.com/', 'v1');
    await vi.waitFor(() => expect(followedHosts('v1').has('b.example.com')).toBe(true));
    expect([...followedHosts('v2')]).toEqual(['b.example.com']);
    expect([...followedHosts('v3')]).toEqual([]);
    const d = reader(LINK, 'v3');
    await wait();
    expect(urls).toEqual(['b.example.com?followed=1']); // the click's own
    expect(shown(d).map((x) => x[1])).toEqual(['globe', 'globe']);
  });

  it('keeps host names only, at most FOLLOWED_CAP, the newest first', () => {
    for (let i = 0; i < FOLLOWED_CAP + 5; i++) rememberFollowed('v1', `h${i}.example.com`);
    rememberFollowed('v1', 'h100.example.com');
    const kept = JSON.parse(localStorage.getItem(FOLLOWED_KEY + ANA)!) as string[];
    expect(kept.length).toBe(FOLLOWED_CAP);
    expect(kept.slice(0, 2)).toEqual(['h100.example.com', `h${FOLLOWED_CAP + 4}.example.com`]);
    expect(followedHosts('v1').has('h0.example.com')).toBe(false);
    localStorage.setItem(FOLLOWED_KEY + ANA, JSON.stringify(['ok.example.com', 'a/../b', 7, 'UP.example.com']));
    expect([...followedHosts('v1')]).toEqual(['ok.example.com']);
  });

  it('an account not remembered leaves nothing on disk', () => {
    rememberFollowed('v3', 'b.example.com');
    expect(sessionStorage.getItem(FOLLOWED_KEY + 'https://a.example#bia')).toContain('b.example.com');
    expect(Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!).filter((k) => k.startsWith(FOLLOWED_KEY))).toEqual([]);
  });

  it('with the setting off, or no book, a click keeps nothing', async () => {
    setLinkFavicons(false);
    linkFollowed('https://b.example.com/', 'v1');
    setLinkFavicons(true);
    linkFollowed('https://b.example.com/', 'unknown-book');
    linkFollowed('mailto:a@b.example.com', 'v1');
    await wait();
    expect([...followedHosts('v1')]).toEqual([]);
    expect(icons).toEqual([]);
  });

  it('signing out erases the list of that account only, and nothing is asked for afterwards', async () => {
    const sync = new SyncCoordinator({ headless: true, feedFactory: () => ({ start() {}, stop() {}, retry() {} }) as never });
    sync.start();
    rememberFollowed('v1', 'b.example.com');
    rememberFollowed('v3', 'b.example.com');
    await accounts.forget(ANA);
    await vi.waitFor(() => expect(localStorage.getItem(FOLLOWED_KEY + ANA)).toBeNull());
    expect([...followedHosts('v3')]).toEqual(['b.example.com']);
    reader(LINK, 'v1');
    linkFollowed('https://b.example.com/', 'v1');
    await wait();
    expect(icons).toEqual([]);
    expect(localStorage.getItem(FOLLOWED_KEY + ANA)).toBeNull();
    sync.stop();
  });

  it('only the click may make the server fetch: drawing never sends followed=1', async () => {
    let cached = false;
    asked = (u) => {
      if (u.includes('followed=1')) cached = true;
      return cached ? null : new Response('{}', { status: 404 });
    };
    rememberFollowed('v1', 'b.example.com'); // followed long ago: the server's copy is gone
    const d = reader(LINK);
    await vi.waitFor(() => expect(shown(d)[1]).toEqual(['b.example.com', 'none']));
    expect(urls).toEqual(['b.example.com']);
    linkFollowed('https://b.example.com/', d);
    await vi.waitFor(() => expect(shown(d)[1]).toEqual(['b.example.com', 'ok']));
    expect(urls).toEqual(['b.example.com', 'b.example.com?followed=1']);
    // Drawn again, and clicked again while its icon is here: nothing more.
    reader(LINK, 'v2');
    linkFollowed('https://b.example.com/', 'v2');
    await wait();
    expect(urls).toHaveLength(2);
  });

  it('turning the setting off erases every list; on again starts from the globe', async () => {
    const d = reader(LINK);
    linkFollowed('https://b.example.com/', d);
    rememberFollowed('v3', 'b.example.com');
    await vi.waitFor(() => expect(shown(d)[1][1]).toBe('ok'));
    setLinkFavicons(false);
    expect(localStorage.getItem(FOLLOWED_KEY + ANA)).toBeNull();
    expect(followedHosts('v3').size).toBe(0);
    await wait();
    setLinkFavicons(true);
    hydrateFavicons(d);
    await wait();
    expect(shown(d).map((x) => x[1])).toEqual(['globe', 'globe']);
    expect(icons).toEqual(['b.example.com']);
  });

  it('a sign-out takes the sites and the recents at once, before any lazy chunk', () => {
    rememberFollowed('v1', 'b.example.com');
    localStorage.setItem(RECENTS_KEY + ANA, '[]');
    localStorage.setItem(RECENTS_KEY + ANA + '2', '[]');
    books.removeAccount(ANA);
    expect(localStorage.getItem(FOLLOWED_KEY + ANA)).toBeNull();
    expect(localStorage.getItem(RECENTS_KEY + ANA)).toBeNull();
    expect(localStorage.getItem(RECENTS_KEY + ANA + '2')).toBe('[]');
  });

  it('signing in again without "remember me" leaves neither list on disk', async () => {
    const sync = new SyncCoordinator({ headless: true, feedFactory: () => ({ start() {}, stop() {}, retry() {} }) as never });
    sync.start();
    rememberFollowed('v1', 'b.example.com');
    localStorage.setItem(RECENTS_KEY + ANA, '[]');
    await signIn('ana', false);
    expect(localStorage.getItem(FOLLOWED_KEY + ANA)).toBeNull();
    expect(localStorage.getItem(RECENTS_KEY + ANA)).toBeNull();
    sync.stop();
  });

  it('a session the server ended erases it too; a start erases the list of an account that left', async () => {
    rememberFollowed('v1', 'b.example.com');
    books.endAccount(ANA);
    await vi.waitFor(() => expect(localStorage.getItem(FOLLOWED_KEY + ANA)).toBeNull());
    rememberFollowed('v3', 'b.example.com');
    localStorage.setItem(FOLLOWED_KEY + 'https://gone.example#x', '["b.example.com"]');
    await sweepBoot();
    expect(localStorage.getItem(FOLLOWED_KEY + 'https://gone.example#x')).toBeNull();
    expect(followedHosts('v3').size).toBe(1);
    await forgetAccount('https://a.example#bia', []);
    expect(followedHosts('v3').size).toBe(0);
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
