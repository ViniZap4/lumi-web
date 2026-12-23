// Who may be told of an issue in a project's room (CRDT protocol §4.5): every
// rule over the issue must also cover the project note, and rules that are not
// known now count as no.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { books } from './books.svelte.ts';
import { hasFolderRoutes, loadFolderRules, onFolderRules, openToRoom, rulesKnown } from './folder-rules.ts';
import { kinds } from './kind-index.svelte.ts';
import { ApiError } from './types.ts';
import type { ApiClient } from './api.ts';

let n = 0;
let v = '';
const next = () => (v = `room-${++n}`);
afterEach(() => kinds.forget(v));

const client = (answer: () => Promise<unknown>) => ({ request: answer }) as unknown as ApiClient;
const rules = (...prefixes: string[]) => client(async () => ({ folders: prefixes.map((prefix) => ({ prefix, level: 'write' })) }));
const ROOM = 'Projetos/Site.md';
const ISSUE = 'RH/Vaga.md';

describe('openToRoom', () => {
  it('an issue under a restricted folder that the project is not in', async () => {
    await loadFolderRules(rules('RH/'), next());
    expect(openToRoom(v, ROOM, ISSUE)).toBe(false);
    expect(openToRoom(v, ROOM, 'Tarefas/Um.md')).toBe(true);
  });
  it('a project wholly inside a restricted folder: everybody in the room can read it', async () => {
    await loadFolderRules(rules('RH/'), next());
    expect(openToRoom(v, 'RH/Projeto.md', ISSUE)).toBe(true);
    expect(openToRoom(v, 'RH/Projeto.md', 'Tarefas/Um.md')).toBe(true);
  });
  it('an issue in a deeper restricted folder than the project', async () => {
    await loadFolderRules(rules('RH/', 'RH/Salários/'), next());
    expect(openToRoom(v, 'RH/Projeto.md', 'RH/Salários/Ana.md')).toBe(false);
    expect(openToRoom(v, 'RH/Projeto.md', ISSUE)).toBe(true);
  });

  it('TestRoomTrap1_NullIsNotNone: never read is not "no rules"; a server without the routes is', async () => {
    next();
    expect(kinds.book(v).restricted ?? null).toBeNull();
    expect(openToRoom(v, ROOM, 'Tarefas/Um.md')).toBe(false);
    await loadFolderRules(client(async () => Promise.reject(new ApiError(404, { error: 'not_found' }))), v);
    expect(hasFolderRoutes(v)).toBe(false);
    expect(openToRoom(v, ROOM, 'Tarefas/Um.md')).toBe(true);
  });

  it('TestRoomTrap2_FailedReloadIsNotKnown: the old list stays on screen but opens nothing', async () => {
    await loadFolderRules(rules('X/'), next());
    expect(openToRoom(v, ROOM, ISSUE)).toBe(true);
    await loadFolderRules(client(async () => Promise.reject(new ApiError(503, { error: 'unavailable' }))), v);
    expect(kinds.book(v).restricted).toEqual(['X']);
    expect(openToRoom(v, ROOM, ISSUE)).toBe(false);
    await loadFolderRules(rules('X/'), v);
    expect(openToRoom(v, ROOM, ISSUE)).toBe(true);
  });

  it('TestRoomTrap3_AsksAgainAfterOneOnItsWay: an answer from before the change opens nothing', async () => {
    next();
    const answers: Array<(x: unknown) => void> = [];
    const c = client(() => new Promise((ok) => answers.push(ok)));
    const first = loadFolderRules(c, v);
    const second = loadFolderRules(c, v); // heard of a change meanwhile
    void loadFolderRules(c, v);
    answers[0]!({ folders: [] });
    await first;
    expect(rulesKnown(v)).toBe(false);
    await new Promise((r) => setTimeout(r, 0));
    expect(answers.length).toBe(2); // once more, not twice
    answers[1]!({ folders: [{ prefix: 'RH/' }] });
    await second;
    expect(openToRoom(v, ROOM, ISSUE)).toBe(false);
    expect(openToRoom(v, ROOM, 'Tarefas/Um.md')).toBe(true);
  });

  it('TestRoomTrap4_UnderTheFolder: anything below it, folded and NFC, and no neighbour that only starts alike', async () => {
    await loadFolderRules(rules('RH/Salários/'), next());
    for (const p of ['RH/Salários/Ana.md', 'rh/salários/2026/a.md', '/RH/SALÁRIOS/a.md', 'RH/Salários/a.md'.normalize('NFD')]) expect(openToRoom(v, ROOM, p)).toBe(false);
    expect(openToRoom(v, ROOM, 'RH/Salários-antigos/a.md')).toBe(true);
  });

  it('TestRoomRules_OfAnotherAccount: what one account was told opens nothing for the next one of the book', async () => {
    const [one, two] = [rules(), rules('RH/')];
    const now = vi.spyOn(books, 'clientForVault').mockReturnValue(one);
    await loadFolderRules(one, next());
    expect(openToRoom(v, ROOM, ISSUE)).toBe(true);
    now.mockReturnValue(two);
    expect(rulesKnown(v)).toBe(false);
    expect(openToRoom(v, ROOM, 'Tarefas/Um.md')).toBe(false);
    await loadFolderRules(two, v);
    expect(openToRoom(v, ROOM, ISSUE)).toBe(false);
    expect(openToRoom(v, ROOM, 'Tarefas/Um.md')).toBe(true);
    now.mockRestore();
  });

  it('TestRoomRules_TakenAway: a rule that is gone counts until the page is loaded again', async () => {
    let now: string[] = ['RH/'];
    const c = client(async () => ({ folders: now.map((prefix) => ({ prefix })) }));
    await loadFolderRules(c, next());
    now = ['People/'];
    await loadFolderRules(c, v);
    expect(kinds.book(v).restricted).toEqual(['People']); // the locks follow the newest
    expect(openToRoom(v, ROOM, ISSUE)).toBe(false);
    expect(openToRoom(v, ROOM, 'People/Vaga.md')).toBe(false);
    expect(openToRoom(v, ROOM, 'Tarefas/Um.md')).toBe(true);
    // A new page is a new client.
    await loadFolderRules(rules('People/'), v);
    expect(openToRoom(v, ROOM, ISSUE)).toBe(true);
  });

  it('tells its readers when a read starts and when it ends', async () => {
    await loadFolderRules(rules(), next());
    const seen: boolean[] = [];
    const stop = onFolderRules((x) => x === v && seen.push(openToRoom(v, ROOM, 'a.md')));
    await loadFolderRules(rules('RH/'), v);
    stop();
    expect(seen).toEqual([false, true]);
  });
});
