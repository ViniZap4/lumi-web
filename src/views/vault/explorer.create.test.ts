// @vitest-environment jsdom
//
// A note made in a folder names its final path in the first request that
// carries its title or its text: POST /notes writes at the book's root,
// where every member reads it, and the folder may be restricted.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createClient, setClientResolver } from '../../lib/api.ts';
import { books } from '../../lib/books.svelte.ts';
import { notes } from '../../lib/notes.svelte.ts';
import { vaults } from '../../lib/vaults.svelte.ts';
import { createNote, opMessage, setTemplateConfig } from '../../lib/templates/templates.ts';
import tt from '../../lib/i18n/catalog/templates.ts';
import type { NoteSummary } from '../../lib/types.ts';
import { ExplorerController } from './explorer.svelte.ts';

type Sent = { method: string; path: string; body: any };
let sent: Sent[] = [];
/** Answers a write; undefined: the note is made. */
let answer: (s: Sent) => [number, unknown] | undefined = () => undefined;
/** The raw answer to a PATCH; null: it is saved. */
let onPatch: (() => Response | Promise<Response>) | null = null;
let content: Record<string, unknown> = {};

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
/** The whole request refused, before any op ran. */
const refusal = (status: number, code: string): [number, unknown] => [status, { error: code, message_pt: code, results: [] }];
/** The path is in use: the op ran, and its own result says so. */
const inUse = (): [number, unknown] => [409, { error: 'conflict', message_pt: 'x', results: [{ ok: false, op: 'note.create', error: { code: 'conflict', message_pt: 'x' } }] }];
const LOST = 'pode já estar na pasta';
const summary = (id: string, path: string, title = id, vault_id = 'v1'): NoteSummary => ({ id, vault_id, path, title, created_at: '', updated_at: '' });

function made(s: Sent): unknown {
  if (s.method !== 'POST') return summary('new', 'x');
  const { path } = s.body.ops[0].args;
  return { results: [{ ok: true, op: 'note.create', result: { path }, steps: [{ note: path, id: 'new', create: true }] }] };
}

const nav = { dir: 'Secreto', removeFolder: vi.fn(), reveal: vi.fn() };
let ex: ExplorerController;

beforeEach(() => {
  sent = [];
  answer = () => undefined;
  onPatch = null;
  const client = createClient('http://server.test', () => 'tok', {
    fetch: async (url: any, init: any = {}) => {
      const path = new URL(String(url), 'http://server.test').pathname;
      const method = init.method ?? 'GET';
      if (method === 'GET') return path.endsWith('/content') ? reply(200, content) : reply(404, { error: 'not_found' });
      const s = { method, path, body: init.body ? JSON.parse(init.body) : null };
      sent.push(s);
      // As the server does: no route under /notes takes an id with a "/".
      if (/\/notes\/.*(\/|%2F)/i.test(path)) return reply(400, { error: 'invalid_note_id' });
      if (method === 'PATCH' && onPatch) return onPatch();
      const a = answer(s);
      return a ? reply(...a) : reply(200, made(s));
    },
  });
  setClientResolver({ forVault: () => client, forAccount: () => client, active: () => client });
  vi.spyOn(books, 'clientForVault').mockReturnValue(client);
  vi.spyOn(notes, 'refresh').mockResolvedValue(undefined as never);
  vi.spyOn(notes, 'select').mockResolvedValue(undefined as never);
  vaults.selectedID = 'v1';
  notes.vaultID = 'v1';
  notes.list = [summary('src', 'src.md', 'Salários')];
  setTemplateConfig('v1', { folder: 'Modelos', rules: [] });
  ex = new ExplorerController({ structuralOffline: false, flash: vi.fn() } as never);
});
afterEach(() => {
  vi.restoreAllMocks();
  setClientResolver(null);
  vaults.selectedID = null;
  notes.vaultID = null;
  notes.list = [];
});

const create = (noteKind?: 'canvas' | 'kanban') => ex.runPlan({ kind: 'create' } as never, { kind: 'note', title: 'Plano 1', folder: 'Secreto', noteKind }, nav as never);
const paste = (over: Partial<NoteSummary> = {}) => {
  const note = { ...notes.list[0], ...over };
  return ex.ops.paste({ kind: 'note', key: 'n:' + note.id, name: note.title, note } as never, nav as never);
};
const op = (s: Sent) => s.body.ops[0];

describe('creating in a folder', () => {
  it.each([[undefined, 'plano-1.md'], ['kanban', 'plano-1.md'], ['canvas', 'plano-1.canvas']] as const)('a new note (%s): one request, at its final path', async (kind, file) => {
    await create(kind);
    expect(sent).toHaveLength(1);
    expect(sent[0].path).toBe('/api/vaults/v1/ops');
    expect(op(sent[0])).toMatchObject({ op: 'note.create', args: { path: `Secreto/${file}`, rules: false } });
    if (kind !== 'canvas') expect(op(sent[0]).args.meta).toEqual({ title: 'Plano 1', ...(kind && { 'kanban-plugin': 'board' }) });
    if (kind === 'kanban') expect(op(sent[0]).args.text).toContain('## A fazer');
    expect(nav.reveal).toHaveBeenLastCalledWith('new');
  });

  it('a paste carries the text, the title and the board marker with the final path', async () => {
    content = { id: 'src', path: 'src.md', frontmatter: { 'kanban-plugin': 'basic' }, body: '## Fila\n' };
    await paste();
    expect(sent).toHaveLength(1);
    expect(op(sent[0]).args).toEqual({ path: expect.stringMatching(/^Secreto\/sal-rios-.*\.md$/), text: '## Fila\n', meta: { title: expect.stringMatching(/^Salários /), 'kanban-plugin': 'basic' }, rules: false });
  });

  describe('a canvas with content', () => {
    const body = '{\n\t"nodes":[{"id":"a","type":"text","text":"x","x":0,"y":0,"width":1,"height":1}],"edges":[]}';
    const pasteCanvas = () => {
      content = { id: 'src', path: 'm.canvas', kind: 'canvas', frontmatter: {}, body };
      return paste({ path: 'm.canvas', kind: 'canvas' });
    };
    const calls = () => sent.map((s) => `${s.method} ${s.path}`);
    const [CREATE, FILL] = ['POST /api/vaults/v1/ops', 'PATCH /api/vaults/v1/notes/new'];

    it('empty at the final path, then its text, as it is, to the new id', async () => {
      await pasteCanvas();
      expect(calls()).toEqual([CREATE, FILL]);
      expect(op(sent[0]).args).toEqual({ path: expect.stringMatching(/^Secreto\/.*\.canvas$/), kind: 'canvas', rules: false });
      expect(sent[1].body).toEqual({ body });
      expect(nav.reveal).toHaveBeenLastCalledWith('new');
    });

    // After a lost answer the canvas may hold the text, or someone's edits.
    it.each([
      ['403', () => reply(403, { error: 'forbidden' })],
      ['409', () => reply(409, { error: 'conflict' })],
      ['500', () => reply(500, { error: 'internal' })],
      ['504', () => new Response('', { status: 504 })],
      ['no network', () => Promise.reject(new TypeError('failed to fetch'))],
      ['200 without JSON', () => new Response('<html>', { status: 200, headers: { 'content-type': 'text/html' } })],
    ] as [string, () => Response | Promise<Response>][])('its text answered with %s: the canvas is never deleted, and the message says to look', async (_name, patch) => {
      onPatch = patch;
      await expect(pasteCanvas()).rejects.toThrow('Não foi possível confirmar a cópia do canvas: confira na pasta antes de tentar de novo.');
      expect(calls()).toEqual([CREATE, FILL]);
      expect(notes.select).not.toHaveBeenCalled();
    });
  });

  it('a name in use: the next one, in the same folder', async () => {
    notes.list = [...notes.list, summary('p', 'Secreto/plano-1.md')];
    answer = (s) => (op(s).args.path === 'Secreto/plano-1-2.md' ? inUse() : undefined);
    await create();
    expect(sent.map((s) => op(s).args.path)).toEqual(['Secreto/plano-1-2.md', 'Secreto/plano-1-3.md']);
  });

  it('a 502, then 409 "still running": one path only, and the note may be there', async () => {
    vi.useFakeTimers();
    try {
      answer = () => (sent.length === 1 ? [502, null] : [409, { error: 'conflict', message_pt: 'x', details: { reason: 'a request with this idempotency_key is still running' }, results: [] }]);
      const p = expect(create()).rejects.toThrow(LOST);
      await vi.runAllTimersAsync();
      await p;
    } finally {
      vi.useRealTimers();
    }
    expect(sent.map((s) => op(s).args.path)).toEqual(['Secreto/plano-1.md', 'Secreto/plano-1.md']);
    expect(sent[1].body.idempotency_key).toBe(sent[0].body.idempotency_key);
  });

  it('no answer at all: one path only, and the note may be there', async () => {
    vi.useFakeTimers();
    try {
      answer = () => [504, null];
      const p = expect(create()).rejects.toThrow(LOST);
      await vi.runAllTimersAsync();
      await p;
    } finally {
      vi.useRealTimers();
    }
    expect(new Set(sent.map((s) => op(s).args.path)).size).toBe(1);
  });

  describe('W7: no network', () => {
    const attempt = async (during: () => void, make: () => Promise<unknown> = create): Promise<unknown> => {
      vi.useFakeTimers();
      try {
        answer = () => {
          during();
          throw new TypeError('failed to fetch');
        };
        const p = make().then(() => null, (e: unknown) => e);
        await vi.runAllTimersAsync();
        return await p;
      } finally {
        vi.useRealTimers();
      }
    };

    it('offline before it was sent and all along: nothing left, so it says offline', async () => {
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      expect(opMessage(await attempt(() => {}), 'x')).toBe('Não foi possível falar com o servidor.'); // the explorer's own
      expect(opMessage(await attempt(() => {}, () => createNote('v1', { path: 'a.md' })), 'x')).toBe(tt.err.offline);
    });

    it('online, or back meanwhile: the note may be there', async () => {
      const on = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
      expect(opMessage(await attempt(() => {}), 'x')).toContain(LOST);
      on.mockReturnValue(false);
      expect(opMessage(await attempt(() => window.dispatchEvent(new Event('online'))), 'x')).toContain(LOST);
    });
  });

  it('by a folder rule, no answer at all: it never says the note was not made', async () => {
    setTemplateConfig('v1', { folder: 'Modelos', rules: [{ folder: 'Secreto', template: 'm.md' }] } as never);
    vi.useFakeTimers();
    try {
      answer = () => [504, null];
      const p = expect(create()).rejects.toThrow(LOST);
      await vi.runAllTimersAsync();
      await p;
    } finally {
      vi.useRealTimers();
    }
    expect(op(sent[0]).args.rules).toBeUndefined();
    expect(new Set(sent.map((s) => op(s).args.path)).size).toBe(1);
  });

  it('a note over the executor\'s 1 MiB is refused with a sentence, before it is sent', async () => {
    content = { id: 'src', path: 'src.md', frontmatter: {}, body: 'é'.repeat(1 << 19) };
    await expect(paste()).rejects.toThrow('grande demais');
    expect(sent).toEqual([]);
  });

  it('every name in use: it stops after 20', async () => {
    answer = inUse;
    await expect(create()).rejects.toThrow();
    expect(sent).toHaveLength(20);
    expect(sent.every((s) => op(s).args.path.startsWith('Secreto/plano-1'))).toBe(true);
  });

  it.each([[403, 'folder_denied'], [404, 'not_found'], [501, 'unsupported'], [500, 'internal'], [422, 'invalid_args']])('refused with %i: it fails, and nothing is sent to the root', async (status, code) => {
    content = { id: 'src', path: 'src.md', frontmatter: {}, body: 'segredo' };
    answer = () => refusal(status, code);
    await expect(create()).rejects.toThrow(code === 'folder_denied' ? 'Você não pode escrever nesta pasta.' : /./);
    await expect(paste()).rejects.toThrow();
    content = { id: 'src', path: 'm.canvas', kind: 'canvas', frontmatter: {}, body: '{"nodes":[]}' };
    await expect(paste({ path: 'm.canvas', kind: 'canvas' })).rejects.toThrow();
    expect(sent.map((s) => s.path)).toEqual(['/api/vaults/v1/ops', '/api/vaults/v1/ops', '/api/vaults/v1/ops']);
    expect(sent.every((s) => op(s).args.path.startsWith('Secreto/'))).toBe(true);
  });

  it('the book changes while its folder rules are read: nothing is made, and it says so', async () => {
    setTemplateConfig('v1', { folder: 'Modelos', rules: [{ folder: 'Secreto', template: 'm.md' }] } as never);
    const L = await import('../../lib/templates/templates.ts');
    const cfg = await L.templateConfig('v1');
    expect(L.folderHasRule(cfg, 'Secreto')).toBe(true);
    const slow = Promise.withResolvers<typeof cfg>();
    const read = vi.spyOn(L, 'templateConfig').mockReturnValue(slow.promise);
    const p = create();
    p.catch(() => {});
    await vi.waitFor(() => expect(read).toHaveBeenCalled());
    notes.vaultID = vaults.selectedID = 'v2';
    slow.resolve(cfg);
    await expect(p).rejects.toThrow('O livro mudou');
    expect(sent).toEqual([]);
  });

  it('a note yanked in another book is not pasted, nor read', async () => {
    const read = vi.spyOn(books.clientForVault('v1')!, 'getNoteContent');
    await expect(paste({ vault_id: 'v2' })).rejects.toThrow('outro livro');
    expect(read).not.toHaveBeenCalled();
    expect(sent).toEqual([]);
  });

  it.each(['Secreto', ''])('the book changes while the source is read: nothing is made, and it says so (in "%s")', async (dir) => {
    content = { id: 'src', path: 'src.md', frontmatter: {}, body: 'segredo' };
    const p = ex.ops.paste({ kind: 'note', key: 'n:src', name: 's', note: notes.list[0] } as never, { ...nav, dir } as never);
    notes.vaultID = vaults.selectedID = 'v2';
    await expect(p).rejects.toThrow('O livro mudou');
    expect(sent).toEqual([]);
  });

  it('a pasted note with links: one create at the final path, its links already rewritten', async () => {
    notes.list = [...notes.list, summary('o', 'outra.md', 'Outra')];
    content = { id: 'src', path: 'src.md', frontmatter: {}, body: 'Ver [o](outra.md#Fim) e [fora](https://a.b/c.md)\n' };
    await paste();
    expect(sent.map((s) => `${s.method} ${s.path}`)).toEqual(['POST /api/vaults/v1/ops']);
    expect(op(sent[0]).args).toMatchObject({ path: expect.stringMatching(/^Secreto\/.*\.md$/), text: 'Ver [o](../outra.md#Fim) e [fora](https://a.b/c.md)\n', rules: false });
  });

  it('links that take a note over 1 MiB as they are rewritten: the same sentence, nothing sent', async () => {
    notes.list = [...notes.list, summary('o', 'outra.md', 'Outra')];
    const links = '[o](outra.md) '.repeat(1000);
    const body = links + 'a'.repeat((1 << 20) - 1024 - 1000 - links.length);
    content = { id: 'src', path: 'src.md', frontmatter: {}, body };
    await expect(paste()).rejects.toThrow('grande demais');
    expect(sent).toEqual([]);
    // The text alone fits.
    content = { ...content, body: body.replaceAll('outra.md', 'https:x') + 'a'.repeat(1000) };
    await paste();
    expect(sent).toHaveLength(1);
  });
});
