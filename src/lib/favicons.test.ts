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
import { FOLLOWED_CAP, ICONS_CAP, accountOf, followedSites, keepIcon, rememberFollowed as rememberSite } from './favicons-followed.ts';
import { forgetAccount, sweepBoot } from './forget-book.ts';
import { memoryLiveText } from './live-text.ts';
import { livePreview } from './live-preview.ts';
import { enhanceRendered } from './rendered-enhance.ts';
import { SyncCoordinator } from './sync.svelte.ts';
import { transcludeIn } from './transclusion/action.ts';
import { Workspace } from '../views/vault/workspace.svelte.ts';
import { clearFaviconCache, fillFavicons, siteFollowed } from './favicons-load.ts';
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

it('the icons\' chunk does not import the books or the accounts: they would leave the app\'s own chunk, and the shell would grow', () => {
  const src = import.meta.glob<string>(['./favicons*.ts', './account-traces.ts', '!./*.test.ts'], { query: '?raw', import: 'default', eager: true });
  expect(Object.keys(src)).toHaveLength(4);
  for (const text of Object.values(src)) expect(text).not.toMatch(/from '.*\/(books|accounts|offline|sync|vaults)\.svelte\.ts'/);
});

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
const ICON = 'data:image/png;base64,iVBORw==';
const rememberFollowed = (vault: string, host: string) => rememberSite(accountOf(vault)!, host);
const followedHosts = (vault: string) => new Set(accountOf(vault) ? followedSites(accountOf(vault)!).keys() : []);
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

  it('draws what is kept on this device, once per site', () => {
    keepIcon(ANA, 'a.example.com', ICON);
    const root = dom('<a data-fav="a.example.com">a</a><a data-fav="a.example.com">a2</a><a data-fav="none.example.com">n</a>');
    fillFavicons(root, 'v1');
    const [a, a2, n] = Array.from(root.querySelectorAll<HTMLElement>('a'));
    expect([a.dataset.favState, a2.dataset.favState, n.dataset.favState]).toEqual(['ok', 'ok', undefined]);
    expect(a.style.getPropertyValue('--fav')).toBe('url("blob:fav-1")');
    expect(a2.style.getPropertyValue('--fav')).toBe('url("blob:fav-1")');
  });

  it('what is not a raster image in storage is never drawn', () => {
    const bad = ['data:image/svg+xml;base64,PHN2Zz4=', 'https://evil.example/x.png', 'data:image/png;base64,x"),url("https://evil.example', 7];
    localStorage.setItem(FOLLOWED_KEY + ANA, JSON.stringify(bad.map((i, n) => [`h${n}.example.com`, i])));
    expect([...followedSites(ANA).values()]).toEqual([null, null, null, null]);
    expect(keepIcon(ANA, 'h0.example.com', bad[0] as string)).toBe(false);
    expect(followedSites(ANA).get('h0.example.com')).toBeNull();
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

  it('clearing the icons forgets the list that was read, too', () => {
    rememberFollowed('v1', 'b.example.com');
    const read = followedSites(ANA);
    expect(followedSites(ANA)).toBe(read);
    clearFaviconCache();
    expect(followedSites(ANA)).not.toBe(read);
  });

  it('drawing never asks, also for a site followed before whose icon is not here', async () => {
    rememberFollowed('v1', 'b.example.com'); // an older version kept the name only
    const d = reader(LINK);
    await wait();
    expect(urls).toEqual([]);
    expect(shown(d)[1]).toEqual(['b.example.com', 'globe']);
    linkFollowed('https://b.example.com/', d);
    await vi.waitFor(() => expect(shown(d)[1]).toEqual(['b.example.com', 'ok']));
    // Drawn again, also after a reload, and clicked again: nothing more.
    clearFaviconCache();
    const again = reader(LINK, 'v2');
    await vi.waitFor(() => expect(shown(again)[1]).toEqual(['b.example.com', 'ok']));
    linkFollowed('https://b.example.com/', 'v2');
    await wait();
    expect(urls).toEqual(['b.example.com?followed=1']);
  });

  it('no icon, a refusal, or a file that is not a small raster image: the globe, and the next click asks again', async () => {
    const image = (type: string, size: number) => new Response(new Uint8Array(size), { status: 200, headers: { 'Content-Type': type } });
    const answers = [
      () => new Response('{}', { status: 404 }),
      () => new Response('{}', { status: 429 }),
      () => image('image/svg+xml', 9),
      () => image('text/html', 9),
      () => image('image/png', 0),
      () => image('image/png', (64 << 10) + 1),
    ];
    for (const a of answers) {
      asked = a;
      await siteFollowed('v1', 'b.example.com');
      expect(followedSites(ANA).get('b.example.com')).toBeNull();
    }
    expect(urls).toHaveLength(answers.length);
  });

  it('icons are bounded in bytes: the oldest go first, the sites stay', () => {
    const big = 'data:image/png;base64,' + 'A'.repeat(80_000);
    const hosts = Array.from({ length: 6 }, (_, i) => `h${i}.example.com`);
    for (const h of hosts) {
      rememberFollowed('v1', h);
      expect(keepIcon(ANA, h, big)).toBe(true);
    }
    expect(localStorage.getItem(FOLLOWED_KEY + ANA)!.length).toBeLessThan(ICONS_CAP + 1000);
    expect([...followedSites(ANA)].map(([h, i]) => [h, !!i])).toEqual([...hosts].reverse().map((h, n) => [h, n < 4]));
  });

  it('storage full: the site is kept without its icon', () => {
    rememberFollowed('v1', 'b.example.com');
    const real = localStorage.setItem.bind(localStorage);
    vi.spyOn(localStorage, 'setItem').mockImplementation((k, v) => {
      if (v.includes('data:')) throw new Error('quota');
      real(k, v);
    });
    keepIcon(ANA, 'b.example.com', ICON);
    expect([...followedSites(ANA)]).toEqual([['b.example.com', null]]);
  });

  it('an icon that comes back after the sign-out, or after the setting went off, is not kept', async () => {
    for (const leave of [() => books.removeAccount(ANA), () => (setLinkFavicons(false), setLinkFavicons(true))]) {
      await signIn('ana', true, 'v1');
      let answer!: (r: Response) => void;
      vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((r) => (answer = r))));
      const p = siteFollowed('v1', 'b.example.com');
      await vi.waitFor(() => expect(answer).toBeTruthy());
      leave();
      answer(new Response(new Uint8Array([137, 80, 78, 71]), { status: 200, headers: { 'Content-Type': 'image/png' } }));
      await p;
      expect(localStorage.getItem(FOLLOWED_KEY + ANA)).toBeNull();
    }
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
