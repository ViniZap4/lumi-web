// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { FileStore, fileErrorText, withSuffix, safeFileName, pastedName, nameFor, type FilesApi } from './store.ts';
import { hydrateFiles, fileLabel } from './hydrate.ts';
import { filesChanged, setFileHost, isLocalFileRef, vaultForElement } from './host.ts';
import { renderMarkdown } from '../markdown.ts';
import { refreshDateChips } from '../date-chips.ts';
import { createClient, type BookFile } from '../api.ts';
import { filePathURL, putFileWith } from './files-api.ts';

const f = (path: string, sha = 'h-' + path, mime = 'image/png'): BookFile => ({ path, size: 10, mime, sha256: sha, updated_at: '' });

function fakeApi(files: BookFile[], opts: { status?: (p: string) => number; puts?: string[]; taken?: Set<string> } = {}): FilesApi & { gets: string[]; lists: number } {
  const api = {
    gets: [] as string[],
    lists: 0,
    listFiles: async () => {
      api.lists++;
      return files;
    },
    getFile: async (_v: string, p: string) => {
      api.gets.push(p);
      const st = opts.status?.(p) ?? 200;
      return new Response(st === 200 ? new Blob(['x'], { type: 'image/png' }) : null, { status: st });
    },
    putFile: async (_v: string, p: string, _b: Blob, o: { create?: boolean }) => {
      opts.puts?.push(p);
      if (o.create && opts.taken?.has(p)) return new Response(null, { status: 412 });
      if (opts.status) {
        const st = opts.status(p);
        if (st !== 200) return new Response(null, { status: st });
      }
      opts.taken?.add(p);
      return new Response(JSON.stringify({ path: p, size: 1, mime: 'image/png', sha256: 'x', updated_at: '' }), { status: 201, headers: { 'Content-Type': 'application/json' } });
    },
  };
  return api;
}

function urls() {
  let n = 0;
  const revoked: string[] = [];
  return { revoked, create: () => `blob:t/${++n}`, revoke: (u: string) => void revoked.push(u) };
}

afterEach(() => setFileHost(null));

describe('files API wire', () => {
  it('encodes each path segment, keeps the slashes', () => {
    expect(filePathURL('attachments/foto 1.png')).toBe('attachments/foto%201.png');
    expect(filePathURL('Formatação/a#b?.png')).toBe('Formata%C3%A7%C3%A3o/a%23b%3F.png');
  });
  it('PUT sends the session header, the type and If-None-Match: * on create', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const c = createClient('https://s.test', () => 'tok', { fetch: (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response('{}', { status: 201, headers: { 'Content-Type': 'application/json' } });
    }) as unknown as typeof fetch });
    await putFileWith(c, 'v1', 'attachments/a b.png', new Blob(['x'], { type: 'image/png' }), { create: true });
    expect(calls[0].url).toBe('https://s.test/api/vaults/v1/files/attachments/a%20b.png');
    const h = calls[0].init.headers as Record<string, string>;
    expect(h['X-Lumi-Token']).toBe('tok');
    expect(h['Content-Type']).toBe('image/png');
    expect(h['If-None-Match']).toBe('*');
    expect(calls[0].init.credentials).toBe('omit');
  });
});

describe('store: resolution, cache and revoke', () => {
  it('resolves relative, root, then unique file name (decoded)', async () => {
    const s = new FileStore(fakeApi([f('attachments/foto.png'), f('Formatação/img/Gráfico 1.png')]), urls());
    expect((await s.resolve('v', 'Comece aqui.md', 'foto.png'))?.path).toBe('attachments/foto.png');
    expect((await s.resolve('v', 'Formatação/a.md', 'img/Gr%C3%A1fico%201.png'))?.path).toBe('Formatação/img/Gráfico 1.png');
    expect(await s.resolve('v', '', 'nada.png')).toBeNull();
  });
  it('caches the list until files change', async () => {
    const api = fakeApi([f('a.png')]);
    const s = new FileStore(api, urls());
    await s.files('v');
    await s.files('v');
    expect(api.lists).toBe(1);
    filesChanged('v');
    await s.files('v');
    expect(api.lists).toBe(2);
  });
  it('one download per (path, sha); LRU eviction revokes', async () => {
    const api = fakeApi([]);
    const u = urls();
    const s = new FileStore(api, u);
    const a = await s.url('v', f('a.png'));
    expect(await s.url('v', f('a.png'))).toBe(a);
    expect(api.gets).toEqual(['a.png']);
    // A new sha is a new entry.
    expect(await s.url('v', f('a.png', 'other'))).not.toBe(a);
    for (let i = 0; i < 80; i++) await s.url('v', f(`n${i}.png`));
    expect(s.size).toBe(80);
    expect(u.revoked).toContain(a);
    s.clear();
    expect(s.size).toBe(0);
  });
  it('a failed download is not retried on every render', async () => {
    const api = fakeApi([], { status: () => 404 });
    const s = new FileStore(api, urls());
    await expect(s.url('v', f('x.png'))).rejects.toMatchObject({ status: 404, message: 'arquivo não encontrado' });
    await expect(s.url('v', f('x.png'))).rejects.toMatchObject({ status: 404 });
    expect(api.gets).toEqual(['x.png']);
  });
});

describe('upload naming', () => {
  it('dedupes with " 2", " 3" on 412', async () => {
    const puts: string[] = [];
    const s = new FileStore(fakeApi([], { puts, taken: new Set(['attachments/foto.png', 'attachments/foto 2.png']) }), urls());
    expect(await s.upload('v', 'foto.png', new Blob(['x']))).toBe('attachments/foto 3.png');
    expect(puts).toEqual(['attachments/foto.png', 'attachments/foto 2.png', 'attachments/foto 3.png']);
  });
  it('maps 413 / 415 to pt-BR reasons', async () => {
    const big = new FileStore(fakeApi([], { status: () => 413 }), urls());
    await expect(big.upload('v', 'a.mp4', new Blob(['x']))).rejects.toMatchObject({ status: 413, message: 'arquivo maior que 25 MB' });
    expect(fileErrorText(415)).toBe('tipo não suportado');
    expect(fileErrorText(400)).toBe('nome de arquivo inválido');
    const api = fakeApi([]);
    api.putFile = async () => new Response(JSON.stringify({ error: 'file_too_large', max_bytes: 10 * 1024 * 1024 }), { status: 413, headers: { 'Content-Type': 'application/json' } });
    await expect(new FileStore(api, urls()).upload('v', 'a.png', new Blob(['x']))).rejects.toMatchObject({ message: 'arquivo maior que 10 MB' });
    api.putFile = async () => new Response(JSON.stringify({ error: 'mirror_read_only' }), { status: 403, headers: { 'Content-Type': 'application/json' } });
    await expect(new FileStore(api, urls()).upload('v', 'a.png', new Blob(['x']))).rejects.toMatchObject({ message: 'livro somente leitura' });
  });
  it('names', () => {
    expect(withSuffix('foto.png', 2)).toBe('foto 2.png');
    expect(withSuffix('LEIAME', 3)).toBe('LEIAME 3');
    expect(safeFileName('../a/b\\c.png')).toBe('a b c.png');
    expect(safeFileName('.lumi')).toBe('lumi');
    expect(safeFileName('a`b.png')).toBe('a b.png');
    expect(pastedName('image/png', new Date(2026, 11, 2, 9, 5, 7))).toBe('colado-20261202-090507.png');
    expect(pastedName('image/jpeg', new Date(2026, 0, 1, 0, 0, 0))).toBe('colado-20260101-000000.jpg');
    expect(nameFor({ name: 'scan', type: 'application/pdf' })).toBe('scan.pdf');
    expect(nameFor({ name: 'x.png', type: '' })).toBe('x.png');
  });
});

describe('rendering: parked sources and the hydrate pass', () => {
  const render = (md: string, path = 'Comece aqui.md') => {
    const root = document.createElement('div');
    root.dataset.notePath = path;
    root.innerHTML = renderMarkdown(md);
    document.body.append(root);
    return root;
  };
  it('local sources never reach src; remote / data stay as before', () => {
    const root = render('![[foto.png|400|center]]\n\n![a](img/b.png)\n\n![[aula.mp4]]\n\n![[manual.pdf]]');
    expect(root.querySelectorAll('[src]').length).toBe(0);
    expect(Array.from(root.querySelectorAll('[data-lumi-src]')).map((e) => e.getAttribute('data-lumi-src'))).toEqual(['foto.png', 'img/b.png', 'aula.mp4', 'manual.pdf']);
    expect(isLocalFileRef('data:image/png;base64,x')).toBe(false);
    expect(isLocalFileRef('blob:x')).toBe(false);
    expect(isLocalFileRef('a%20b.png')).toBe(true);
    root.remove();
  });
  // The fault: a note forges the chip hydrate.ts leaves for a missing file,
  // and hydrate builds the element, attributes and HTML the note chose.
  const forged = (tag: string, extra: string) => `<span class="md-file-missing" data-lumi-src="foto.png" data-lumi-tag="${tag}" ${extra}>f</span>`;
  it.each([
    ['HTML nobody sanitised', forged('a', 'data-lumi-inner="&lt;img src=x onerror=alert(1)&gt;&lt;form action=https://evil.example.com&gt;&lt;input name=p&gt;&lt;/form&gt;"')],
    ['an attribute that runs script', forged('img', 'data-lumi-orig-onerror="alert(1)" data-lumi-orig-onclick="alert(1)"')],
    ['a tag of its choice', forged('iframe', 'data-lumi-orig-srcdoc="&lt;p&gt;x&lt;/p&gt;"')],
    ['a script', forged('script', '')],
  ])('a note cannot forge a missing-file chip: %s', async (_name, html) => {
    const root = render(html);
    await hydrateFiles(root, { store: new FileStore(fakeApi([f('foto.png')]), urls()), vaultID: 'v' });
    expect(root.querySelector('form, input, iframe, script, [onerror], [onclick], [srcdoc]')?.outerHTML ?? null).toBeNull();
    expect(root.querySelector('[data-lumi-src], [data-lumi-tag], [data-lumi-inner]')).toBeNull();
    root.remove();
  });
  it('a note cannot say which book, pane or note its links and files belong to', async () => {
    const root = render([
      '<div data-lumi-vault="other" data-leaf="p2" data-note-path="Z/z.md">\n\n![a](foto.png)\n\n</div>',
      '<p data-LUMI-Vault="other"><a href="https://x.example.com/" data-lumi-vault="other" data-leaf="p2">x</a></p>',
      '<iframe src="https://www.youtube-nocookie.com/embed/x" data-lumi-vault="other"></iframe>',
    ].join('\n\n'), 'Aqui/n.md');
    setFileHost({ vaultID: () => 'mine', notePath: () => 'Aqui/n.md' });
    const inside = [...root.querySelectorAll('*')];
    expect(inside.filter((e) => e.matches('[data-lumi-vault], [data-leaf], [data-note-path]'))).toEqual([]);
    expect(inside.map((e) => vaultForElement(e)).every((v) => v === 'mine')).toBe(true);
    const asked: string[] = [];
    const api = fakeApi([f('foto.png')]);
    const list = api.listFiles;
    api.listFiles = (v: string) => (asked.push(v), list(v));
    await hydrateFiles(root, { store: new FileStore(api, urls()) });
    expect(new Set(asked)).toEqual(new Set(['mine']));
    expect(root.querySelector('img')?.dataset.lumiState).toBe('ok');
    setFileHost(null);
    root.remove();
  });
  it.each([['a cross-book pane or a hover card', 'other'], ['the open book', '']])('the book the app itself marks still decides: %s', async (_name, vault) => {
    setFileHost({ vaultID: () => 'mine', notePath: () => 'n.md' });
    const pane = document.createElement('div');
    if (vault) pane.dataset.lumiVault = vault;
    pane.dataset.notePath = 'Pasta/n.md';
    pane.innerHTML = renderMarkdown('![a](foto.png)');
    document.body.append(pane);
    const asked: string[] = [];
    const api = fakeApi([f('Pasta/foto.png')]);
    const list = api.listFiles;
    api.listFiles = (v: string) => (asked.push(v), list(v));
    await hydrateFiles(pane, { store: new FileStore(api, urls()) });
    expect(asked).toEqual([vault || 'mine']);
    expect(pane.querySelector('img')?.dataset.lumiPath).toBe('Pasta/foto.png');
    setFileHost(null);
    pane.remove();
  });
  // A copy of a chip (cached, cloned, put back as a string) has no original:
  // it is built again from a tag of the list, KEPT and text, never HTML.
  it('a chip straight to hydrate, forged: no HTML, tag or attribute of its choice', async () => {
    const root = document.createElement('div');
    const inner = 'data-lumi-inner="&lt;meta http-equiv=refresh content=0&gt;&lt;img src=x onerror=alert(1)&gt;&lt;style&gt;*{}&lt;/style&gt;"';
    root.innerHTML = forged('a', inner) + forged('iframe', 'data-lumi-orig-srcdoc="x" data-lumi-orig-alt="ok"') + forged('script', '') + forged('img', 'data-lumi-orig-onerror="alert(1)" data-lumi-class="z"');
    await hydrateFiles(root, { store: new FileStore(fakeApi([f('foto.png')]), urls()), vaultID: 'v' });
    expect([...root.querySelectorAll('*')].map((e) => e.tagName)).toEqual(['A', 'IMG', 'IMG', 'IMG']);
    expect(root.querySelector('a')!.textContent).toBe('foto.png');
    expect(root.querySelector('img')!.getAttribute('alt')).toBe('ok');
    expect(root.innerHTML).not.toMatch(/onerror|srcdoc|meta|style/);
  });
  it('a chip carries no HTML of the element it stands for', async () => {
    const root = render('![[some.pdf|Relatório]]');
    await hydrateFiles(root, { store: new FileStore(fakeApi([]), urls()), vaultID: 'v' });
    const chip = root.querySelector('.md-file-missing')!;
    expect(chip.getAttributeNames().filter((n) => /inner|class$/.test(n) && n !== 'class')).toEqual([]);
    expect(chip.outerHTML).not.toContain('&lt;');
    root.remove();
  });
  const COPIES: [string, (root: HTMLElement) => HTMLElement][] = [
    ['cloned', (r) => r.cloneNode(true) as HTMLElement],
    ['put back as a string', (r) => Object.assign(document.createElement('div'), { innerHTML: r.innerHTML })],
  ];
  it.each(COPIES)('a missing file whose chip was %s comes back plain and safe', async (_how, copy) => {
    const root = render('![Foto](some.png)\n\n![[some.pdf|Relatório]]\n\n![[some.mp4]]');
    await hydrateFiles(root, { store: new FileStore(fakeApi([]), urls()), vaultID: 'v' });
    const again = copy(root);
    root.remove();
    expect(again.querySelectorAll('.md-file-missing')).toHaveLength(3);
    await hydrateFiles(again, { store: new FileStore(fakeApi([f('some.png'), f('some.pdf', 's', 'application/pdf'), f('some.mp4', 'm', 'video/mp4')]), urls()), vaultID: 'v' });
    expect(again.querySelector('.md-file-missing')).toBeNull();
    const img = again.querySelector('img')!;
    expect([img.alt, img.getAttribute('src')]).toEqual(['Foto', expect.stringMatching(/^blob:/)]);
    const a = again.querySelector('a')!;
    expect([a.textContent, a.children.length, a.target, a.rel]).toEqual(['some.pdf', 0, '_blank', 'noopener noreferrer']);
    expect(a.getAttribute('href')).toMatch(/^blob:/);
    expect(again.querySelector('video')!.controls).toBe(true);
  });
  it.each([
    ['![Foto](some.png)', 'IMG'], ['![[some.mp4]]', 'VIDEO'], ['![[some.mp3]]', 'AUDIO'], ['![[some.pdf]]', 'A'],
  ])('a file that was missing comes back whole: %s', async (md, tag) => {
    const root = render(md);
    const el = root.querySelector<HTMLElement>('[data-lumi-src]')!;
    const was = { tag: el.tagName, cls: el.className, text: el.textContent, alt: el.getAttribute('alt') };
    expect(was.tag).toBe(tag);
    await hydrateFiles(root, { store: new FileStore(fakeApi([]), urls()), vaultID: 'v' });
    expect(root.querySelector('.md-file-missing')).not.toBeNull();
    const file = md.replace(/.*(some\.\w+).*/, '$1');
    await hydrateFiles(root, { store: new FileStore(fakeApi([f(file)]), urls()), vaultID: 'v' });
    const back = root.querySelector<HTMLElement>('[data-lumi-state="ok"]')!;
    expect({ tag: back.tagName, cls: back.className, text: back.textContent, alt: back.getAttribute('alt') }).toEqual(was);
    expect(back.getAttribute(tag === 'A' ? 'href' : 'src')).toMatch(/^blob:/);
    root.remove();
  });
  it('a note cannot claim another site\'s icon', () => {
    const root = render('<p data-fav="evil.example.com" data-fav-state="ok"><a href="https://x.example.com/">x</a></p>');
    expect([...root.querySelectorAll<HTMLElement>('[data-fav], [data-fav-state]')].map((e) => [e.tagName, e.dataset.fav, e.dataset.favState])).toEqual([['A', 'x.example.com', undefined]]);
    root.remove();
  });
  it('found files get blob URLs; PDF cards open in a new tab; missing ones become chips', async () => {
    const api = fakeApi([f('attachments/foto.png'), f('docs/manual.pdf', 's', 'application/pdf')]);
    const s = new FileStore(api, urls());
    const root = render('![[foto.png|400|center]]\n\n![[manual.pdf]]\n\n![[sumiu.png]]');
    await hydrateFiles(root, { store: s, vaultID: 'v' });
    const img = root.querySelector('img')!;
    expect(img.getAttribute('src')).toMatch(/^blob:t\//);
    expect(img.dataset.lumiState).toBe('ok');
    const pdf = root.querySelector<HTMLAnchorElement>('a.md-embed-file')!;
    expect(pdf.getAttribute('href')).toMatch(/^blob:/);
    expect(pdf.target).toBe('_blank');
    const chip = root.querySelector<HTMLElement>('.md-file-missing')!;
    expect(chip.textContent).toContain('sumiu.png');
    expect(chip.textContent).toContain('não encontrado');
    expect(root.querySelector('img[src=""], img:not([src])')).toBeNull();
    // The file appears later: the next pass restores an image.
    const api2 = fakeApi([f('attachments/foto.png'), f('sumiu.png')]);
    await hydrateFiles(root, { store: new FileStore(api2, urls()), vaultID: 'v' });
    expect(root.querySelector('.md-file-missing')).toBeNull();
    expect(root.querySelectorAll('img[src^="blob:"]').length).toBe(2);
    root.remove();
  });
  it('the anonymous public reader (no book) shows chips and fetches nothing', async () => {
    const api = fakeApi([f('foto.png')]);
    const root = render('![[foto.png]]');
    await hydrateFiles(root, { store: new FileStore(api, urls()), vaultID: null });
    expect(root.querySelector('.md-file-missing')).not.toBeNull();
    expect(api.lists + api.gets.length).toBe(0);
    root.remove();
  });
  it('offline reads as offline', async () => {
    const api = fakeApi([f('foto.png')]);
    api.listFiles = vi.fn(async () => {
      throw Object.assign(new Error('net'), { status: 0 });
    });
    const root = render('![[foto.png]]');
    await hydrateFiles(root, { store: new FileStore(api, urls()), vaultID: 'v' });
    expect(root.querySelector('.md-file-missing-why')?.textContent).toBe('offline');
    root.remove();
  });
  it('a cross-book pane resolves its files in its own book, the rest in the open book', async () => {
    setFileHost({ vaultID: () => 'open', notePath: () => '' });
    const asked: string[] = [];
    const api = fakeApi([f('foto.png')]);
    const list = api.listFiles;
    api.listFiles = (async (v: string) => {
      asked.push(v);
      return list(v);
    }) as typeof api.listFiles;
    const pane = document.createElement('section');
    pane.dataset.lumiVault = 'other';
    pane.dataset.notePath = 'n.md';
    pane.innerHTML = renderMarkdown('![[foto.png]]');
    const home = document.createElement('div');
    home.innerHTML = renderMarkdown('![[foto.png]]');
    const root = document.createElement('div');
    root.append(home, pane);
    document.body.appendChild(root);
    await hydrateFiles(root, { store: new FileStore(api, urls()) });
    expect(asked.sort()).toEqual(['open', 'other']);
    expect(vaultForElement(pane.querySelector('img'))).toBe('other');
    expect(vaultForElement(home.querySelector('img'))).toBe('open');
    root.remove();
  });
  it('labels decode', () => {
    expect(fileLabel('img/Gr%C3%A1fico%201.png')).toBe('Gráfico 1.png');
  });
});

describe('editor upload: placeholder + one ranged insert', () => {
  it('the placeholder maps through edits; success is one insert at its spot; failure toasts', async () => {
    const { EditorState } = await import('@codemirror/state');
    const { EditorView } = await import('@codemirror/view');
    const { attachmentUploads } = await import('./editor.ts');
    const { uploadAt, pendingUploads } = await import('./upload-run.ts');
    const { undoUnit } = await import('../undo-unit.ts');
    let release!: (p: string) => void;
    const notes: string[] = [];
    let where = 'Antes/n.md';
    const deps = {
      vaultID: () => 'v',
      notePath: () => where,
      upload: (_v: string, _f: File, name: string) => new Promise<string>((r) => (release = (p) => r(p || 'attachments/' + name))),
      notify: (t: string) => void notes.push(t),
      now: () => new Date(2026, 11, 2, 10, 0, 0),
    };
    const view = new EditorView({ state: EditorState.create({ doc: 'abc\ndef', extensions: [attachmentUploads(deps)] }), parent: document.body });
    const trs: Array<{ changes: string; unit: boolean }> = [];
    const orig = view.dispatch.bind(view);
    view.dispatch = ((...a: Parameters<typeof view.dispatch>) => {
      const tr = view.state.update(...(a as [never]));
      if (tr.docChanged) trs.push({ changes: JSON.stringify(tr.changes.toJSON()), unit: !!tr.annotation(undoUnit) });
      orig(tr);
    }) as typeof view.dispatch;
    const file = new File(['x'], 'image.png', { type: 'image/png' });
    const done = uploadAt(view, 4, [file], deps);
    await new Promise((r) => setTimeout(r, 0));
    // The placeholder is a decoration, not text.
    expect(view.state.doc.toString()).toBe('abc\ndef');
    expect(view.dom.querySelector('.cm-upload-pending')?.textContent).toContain('colado-20261202-100000.png');
    // A remote / local edit before it moves it.
    view.dispatch({ changes: { from: 0, insert: 'XY' } });
    const at: number[] = [];
    view.state.field(pendingUploads).between(0, view.state.doc.length, (from) => void at.push(from));
    expect(at).toEqual([6]);
    where = 'Projetos/n.md'; // the note moved while the file was on its way
    release('');
    await done;
    expect(view.state.doc.toString()).toBe('XYabc\n![colado-20261202-100000.png](../attachments/colado-20261202-100000.png)def');
    expect(trs.at(-1)).toEqual({ changes: JSON.stringify([6, [0, '![colado-20261202-100000.png](../attachments/colado-20261202-100000.png)'], 3]), unit: true });
    expect(view.state.field(pendingUploads).size).toBe(0);
    // Failure: chip gone, toast with the reason, doc untouched.
    const failing = { ...deps, upload: () => Promise.reject(new Error('arquivo maior que 25 MB')) };
    await uploadAt(view, 0, [new File(['x'], 'big.mp4', { type: 'video/mp4' })], failing);
    expect(notes.at(-1)).toBe('big.mp4: arquivo maior que 25 MB');
    expect(view.state.field(pendingUploads).size).toBe(0);
    // A type the server refuses never uploads.
    await uploadAt(view, 0, [new File(['x'], 'nota.svg', { type: 'image/svg+xml' })], failing);
    expect(notes.at(-1)).toBe('nota.svg: tipo não suportado');
    view.destroy();
  });
});

describe('an upload that lands with nowhere to write', () => {
  it.each(['closed', 'removed'] as const)('editor or spot %s: says the file is in the book, by its stored name', async (how) => {
    const { EditorState } = await import('@codemirror/state');
    const { EditorView } = await import('@codemirror/view');
    const { uploadAt, removePending, pendingUploads } = await import('./upload-run.ts');
    let release!: (p: string) => void;
    const said: string[] = [];
    const view = new EditorView({ state: EditorState.create({ doc: 'abc' }), parent: document.body });
    const done = uploadAt(view, 1, [new File(['x'], 'foto.png', { type: 'image/png' })], {
      vaultID: () => 'v', notePath: () => 'n.md', upload: () => new Promise<string>((r) => (release = r)), notify: (t) => void said.push(t),
    });
    await new Promise((r) => setTimeout(r, 0));
    if (how === 'closed') view.destroy();
    else {
      const id = view.state.field(pendingUploads).iter().value!.spec.widget.id;
      view.dispatch({ effects: removePending.of(id) });
    }
    release('attachments/foto 2.png');
    await done;
    expect(said).toEqual(['foto 2.png foi enviado e está nos arquivos do livro, mas não entrou na nota.']);
    expect(view.state.doc.toString()).toBe('abc');
    view.destroy();
  });
});

describe('/changes file entries', () => {
  it('a page with only file entries and more=true advances the cursor (no stall)', async () => {
    const { changesCursor, changedFilePaths } = await import('../feed.ts');
    const page = { notes: [], deleted: [], files: [{ kind: 'file' as const, path: 'attachments/a.png', op: 'put' as const, sha256: 'x', seq: 41 }, { kind: 'file' as const, path: 'b.pdf', op: 'delete' as const, seq: 42 }], more: true, head: 90 };
    expect(changesCursor(40, page)).toBe(42);
    expect(changedFilePaths(page)).toEqual(['attachments/a.png', 'b.pdf']);
    // Max across notes, deleted and files; the head counts on the last page.
    expect(changesCursor(0, { notes: [{ change_seq: 5 } as never], deleted: [{ id: 'x', seq: 7 }], files: [{ kind: 'file', path: 'p', op: 'put', seq: 6 }], more: true, head: 9 })).toBe(7);
    expect(changesCursor(0, { notes: [], deleted: [], files: [{ kind: 'file', path: 'p', op: 'put', seq: 6 }], more: false, head: 9 })).toBe(9);
    // Older servers: no files array.
    expect(changesCursor(3, { notes: [], deleted: [], more: false, head: 3 })).toBe(3);
  });
  it('a changed path drops its blob and reloads the elements showing it', async () => {
    setFileHost({ vaultID: () => 'v', notePath: () => '' });
    const u = urls();
    let sha = 'one';
    const api = fakeApi([]);
    api.listFiles = async () => [f('attachments/a.png', sha)];
    const s = new FileStore(api, u);
    const root = document.createElement('div');
    root.innerHTML = renderMarkdown('![[a.png]]');
    document.body.append(root);
    await hydrateFiles(root, { store: s, vaultID: 'v' });
    const first = root.querySelector('img')!.getAttribute('src');
    expect(root.querySelector('img')!.dataset.lumiPath).toBe('attachments/a.png');
    sha = 'two';
    filesChanged('v', ['attachments/a.png']);
    expect(root.querySelector('img')!.dataset.lumiState).toBeUndefined();
    await hydrateFiles(root, { store: s, vaultID: 'v' });
    expect(u.revoked).toContain(first);
    expect(root.querySelector('img')!.getAttribute('src')).not.toBe(first);
    root.remove();
  });
});

it('what the renderer drops from a note keeps the date chip of an overdue task', () => {
  const root = document.createElement('div');
  root.innerHTML = renderMarkdown('- [ ] a 📅 2001-01-01');
  refreshDateChips(root);
  expect(root.querySelector('.md-date')!.className).toContain('md-overdue');
});
