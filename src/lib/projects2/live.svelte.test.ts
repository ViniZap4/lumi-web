// @vitest-environment jsdom
//
// The people on a project (CRDT protocol §4.5, `at` v "project"): what this
// window says in the project note's room, and what it draws of the others.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness';

const room = vi.hoisted(() => ({ join: vi.fn(), left: 0 }));
vi.mock('../presence-join.ts', () => ({ joinRoom: room.join }));
vi.mock('../editor-boot.ts', async () => {
  const { account } = await import('../../test/fixtures/project-live.svelte.ts');
  return { bindingOf: () => (void account.read, 'https://s.test|' + account.now) };
});

import { books } from '../books.svelte.ts';
import { loadFolderRules } from '../folder-rules.ts';
import { notes } from '../notes.svelte.ts';
import { kinds } from '../kind-index.svelte.ts';
import { ApiError } from '../types.ts';
import type { ApiClient } from '../api.ts';
import { issueRef } from '../live-presence.ts';
import { account, Src } from '../../test/fixtures/project-live.svelte.ts';
import { ProjectLive } from './live.svelte.ts';
import type { Row } from './types.ts';

(globalThis as any).CSS ??= { escape: (s: string) => s.replace(/[^\w-]/g, (c) => `\\${c.charCodeAt(0).toString(16)} `) };

let n = 0;
let v = '';
let me: Awareness;
let src: Src;
let live: ProjectLive | null = null;
let answer: () => Promise<unknown>;
const client = { request: () => answer() } as unknown as ApiClient;
const rules = (...p: string[]) => async () => ({ folders: p.map((prefix) => ({ prefix })) });
/** Never under 300 ms: shorter waits fail while the whole suite runs beside this file. */
const settle = (ms = 0) => new Promise((r) => setTimeout(r, Math.max(ms, 300)));
const at = (a: Awareness = me) => (a.getLocalState() as any)?.at;
const row = (path: string, status = 'todo'): Row => ({ path, key: path.slice(0, 2), title: `Title ${path}`, type: 'task', status, category: 'todo', rank: path, projects: ['P/Site.md'] });
const ref = async (path: string) => (await issueRef(v, 'id:' + path))!;

beforeEach(() => {
  v = `live-${++n}`;
  room.left = 0;
  account.now = 'u1';
  me = new Awareness(new Y.Doc());
  me.setLocalState({ user: { name: 'Ana', color: '#7aa2f7' } });
  room.join.mockReset().mockImplementation(async () => (void account.read, { awareness: me, over: () => false, leave: () => room.left++ }));
  vi.spyOn(books, 'clientForVault').mockReturnValue(client);
  answer = rules();
  src = new Src(v, [row('T/A.md'), row('T/B.md'), row('RH/C.md', 'doing')]);
});
afterEach(() => {
  live?.destroy();
  live = null;
  document.body.innerHTML = '';
  kinds.forget(v);
  me.destroy();
  notes.vaultID = null;
  notes.stale = false;
  vi.restoreAllMocks();
});
async function open(): Promise<ProjectLive> {
  live = new ProjectLive(src);
  await settle();
  return live;
}
function peer(state: Record<string, unknown>): Awareness {
  const a = new Awareness(new Y.Doc());
  a.setLocalState({ user: { name: 'Bia', color: '#9ece6a' }, ...state });
  applyAwarenessUpdate(me, encodeAwarenessUpdate(a, [a.clientID]), 'ws');
  return a;
}
const marks = () => [...document.querySelectorAll<HTMLElement>('[data-testid="peer-mark"]')];
const ghosts = () => [...document.querySelectorAll<HTMLElement>('[data-testid="peer-ghost"]')];

describe('what this window says', () => {
  it('the view and the issue, by its ref; never a path, a key or a title', async () => {
    src.on = { path: 'T/A.md', edit: true };
    await open();
    const issue = await ref('T/A.md');
    // The first one also loads the chunk that hashes, slow while the whole suite runs.
    await vi.waitFor(() => expect(at()).toEqual({ v: 'project', view: 'board', issue, edit: true }), 5_000);
    expect(JSON.stringify(me.getLocalState())).not.toMatch(/T\/A|Title|id:/);
    src.which = 'cycle';
    src.on = null;
    await settle();
    expect(at()).toEqual({ v: 'project', view: 'sprint' });
  });

  it('a drag over a status, the neighbour, and the drop until the move is confirmed', async () => {
    const l = await open();
    l.dragging({ path: 'T/A.md', col: 'todo', before: 'T/B.md' });
    await settle();
    l.dragging({ path: 'T/A.md', col: 'todo', before: 'T/B.md' });
    await settle();
    expect(at().drag).toEqual({ issue: await ref('T/A.md'), col: 'todo', before: await ref('T/B.md') });
    l.dropped({ path: 'T/A.md', col: 'doing' }, Promise.resolve(true));
    expect(at().drag).toEqual({ issue: await ref('T/A.md'), col: 'doing', done: true });
    await settle(2150);
    expect(at().drag).toBeUndefined();
  });

  it('Esc and a refused move take the ghost away at once; a status that is not of the project is not said', async () => {
    const l = await open();
    l.dragging({ path: 'T/A.md', col: 'todo' });
    await settle();
    expect(at().drag).toBeDefined();
    l.dragging(null);
    expect(at()?.drag).toBeUndefined();
    l.dropped({ path: 'T/A.md', col: 'doing' }, Promise.resolve(false));
    await settle(20);
    expect(at()?.drag).toBeUndefined();
    l.dragging({ path: 'T/A.md', col: '~other' });
    await settle();
    expect(at().drag).toBeUndefined();
  });

  it('TestProjectLive_ReaderSaysNothing', async () => {
    me.setLocalState(null);
    src.on = { path: 'T/A.md', edit: false };
    await open();
    expect(me.getLocalState()).toBeNull();
    peer({});
    await settle(40);
    expect(live!.people.map((p) => p.name)).toEqual(['Bia']);
  });

  it('TestProjectLive_StaysInTheRoom: the books are read again and nothing changed', async () => {
    src.on = { path: 'T/A.md', edit: false };
    await open();
    const said: any[] = [];
    me.on('update', () => said.push(at()));
    account.read++;
    await settle();
    expect(room.join).toHaveBeenCalledTimes(1);
    expect(room.left).toBe(0);
    expect(said).toEqual([]);
    account.now = 'u2'; // another account is another room
    await settle();
    expect(room.join).toHaveBeenCalledTimes(2);
    expect(room.left).toBe(1);
  });

  it('leaves the room when the view closes', async () => {
    const l = await open();
    l.destroy();
    live = null;
    expect(at()).toBeNull();
    expect(room.left).toBe(1);
  });
});

describe('restricted folders', () => {
  it('TestProjectLive_RestrictedIssueIsNotNamed: only the view, also in a drag', async () => {
    answer = rules('RH/');
    src.on = { path: 'RH/C.md', edit: true };
    const l = await open();
    expect(at()).toEqual({ v: 'project', view: 'board' });
    l.dragging({ path: 'RH/C.md', col: 'todo', before: 'T/B.md' });
    await settle();
    expect(at()).toEqual({ v: 'project', view: 'board' });
  });

  it('a neighbour that may not be named is left for the next one that may', async () => {
    answer = rules('RH/');
    src.list = [row('T/A.md'), row('RH/C.md', 'doing'), row('T/D.md', 'doing')];
    const l = await open();
    for (let i = 0; i < 2; i++) {
      l.dragging({ path: 'T/A.md', col: 'doing', before: 'RH/C.md' });
      await settle();
    }
    expect(at().drag.before).toBe(await ref('T/D.md'));
    src.list = [row('T/A.md'), row('RH/C.md', 'doing')];
    await settle();
    expect(at().drag).toEqual({ issue: await ref('T/A.md'), col: 'doing' });
  });

  it('a project inside the restricted folder: everybody there can read it', async () => {
    answer = rules('RH/');
    src.notePath = 'RH/Site.md';
    src.on = { path: 'RH/C.md', edit: false };
    await open();
    expect(at().issue).toBe(await ref('RH/C.md'));
  });

  it('rules that did not come: nothing but the view', async () => {
    answer = async () => Promise.reject(new ApiError(503, { error: 'unavailable' }));
    src.on = { path: 'T/A.md', edit: false };
    await open();
    expect(at()).toEqual({ v: 'project', view: 'board' });
  });

  it('TestProjectLive_WithdrawnWhileDragging: a rule made during the drag takes it back in the same step', async () => {
    const l = await open();
    for (let i = 0; i < 2; i++) {
      l.dragging({ path: 'RH/C.md', col: 'doing' });
      await settle();
    }
    expect(at().drag).toBeDefined();
    const said: unknown[] = [];
    me.on('update', () => said.push(at()));
    answer = rules('RH/');
    const read = loadFolderRules(client, v); // what the event of a new rule does
    expect(at()?.drag).toBeUndefined(); // before any answer
    expect(at()?.issue).toBeUndefined();
    await read;
    await settle();
    expect(at()).toEqual({ v: 'project', view: 'board' });
    expect(said.some((a: any) => a?.issue)).toBe(false);
  });

  it('TestProjectLive_AnotherAccountsRulesSayNothing: the book changes to an account that sees more', async () => {
    src.on = { path: 'RH/C.md', edit: true };
    await open(); // u1 is not told of RH/: no rules
    const l = live!;
    me.setLocalState({ user: { name: 'Ana', color: '#7aa2f7' } });
    const said: any[] = [];
    me.on('update', () => said.push(at()));
    let tell!: (x: unknown) => void;
    const other = { request: () => new Promise((ok) => (tell = ok)) } as unknown as ApiClient;
    // An answer for u1 that is still on its way, and lands after the change.
    let late!: (x: unknown) => void;
    answer = () => new Promise((ok) => (late = ok));
    const old = loadFolderRules(client, v);
    said.length = 0;
    vi.mocked(books.clientForVault).mockReturnValue(other);
    account.now = 'u2';
    await settle();
    l.dragging({ path: 'RH/C.md', col: 'doing' });
    await settle();
    tell({ folders: [{ prefix: 'RH/' }] });
    await settle();
    late({ folders: [] });
    await old;
    l.dragging({ path: 'RH/C.md', col: 'todo' });
    await settle();
    expect(kinds.book(v).restricted).toEqual(['RH']);
    expect(at()).toEqual({ v: 'project', view: 'board' });
    expect(said.some((a) => a?.issue || a?.drag || a?.edit)).toBe(false);
  });

  it('TestProjectLive_RenamedRestrictedFolder: the new rule is here before the new paths, or without them', async () => {
    answer = rules('RH/');
    src.on = { path: 'RH/C.md', edit: true };
    const l = await open();
    const said: any[] = [];
    me.on('update', () => said.push(at()));
    answer = rules('People/');
    await loadFolderRules(client, v); // the list and the rows never come
    for (const col of ['doing', 'todo']) {
      l.dragging({ path: 'RH/C.md', col });
      await settle();
    }
    expect(at()).toEqual({ v: 'project', view: 'board' });
    // As the neighbour of an issue that may be named, too.
    src.list = [row('T/A.md'), row('RH/C.md')];
    for (let i = 0; i < 2; i++) {
      l.dragging({ path: 'T/A.md', col: 'todo', before: 'RH/C.md' });
      await settle();
    }
    expect(at().drag).toEqual({ issue: await ref('T/A.md'), col: 'todo' });
    expect(JSON.stringify(said)).not.toContain(await ref('RH/C.md'));
  });

  it('TestProjectLive_CachedListNamesNothing: paths from an earlier visit, until the list is read', async () => {
    notes.vaultID = v;
    notes.stale = true;
    answer = rules('People/'); // renamed since: RH/ was never heard of here
    src.on = { path: 'RH/C.md', edit: true };
    await open();
    expect(at()).toEqual({ v: 'project', view: 'board' });
    src.list = [row('T/A.md'), row('People/C.md', 'doing')];
    src.on = { path: 'T/A.md', edit: false };
    await settle();
    expect(at()).toEqual({ v: 'project', view: 'board' });
    notes.stale = false;
    await settle();
    expect(at().issue).toBe(await ref('T/A.md'));
    src.on = { path: 'People/C.md', edit: true };
    await settle();
    expect(at()).toEqual({ v: 'project', view: 'board' });
  });

  it('an issue moved into the restricted folder is judged again', async () => {
    answer = rules('RH/');
    src.on = { path: 'T/A.md', edit: false };
    await open();
    expect(at().issue).toBeDefined();
    src.on = { path: 'RH/C.md', edit: false };
    await settle();
    expect(at()).toEqual({ v: 'project', view: 'board' });
  });
});

describe('what it draws of the others', () => {
  it('the card they are on and the ghost of their drag, which ends when the issue arrives', async () => {
    await open();
    const [a, b] = [await ref('T/A.md'), await ref('T/B.md')];
    const bia = peer({ at: { v: 'project', view: 'board', issue: a, drag: { issue: a, col: 'doing' } } });
    await settle(60);
    expect(marks()[0]!.closest('[data-card]')!.getAttribute('data-card')).toBe('T/A.md');
    expect(ghosts()[0]!.closest('[data-stage]')!.getAttribute('data-stage')).toBe('doing');
    expect(ghosts()[0]!.textContent).toContain('T/ Title T/A.md');
    const say = (s: unknown) => {
      bia.setLocalStateField('at', s);
      applyAwarenessUpdate(me, encodeAwarenessUpdate(bia, [bia.clientID]), 'ws');
    };
    say({ v: 'project', view: 'board', issue: a, drag: { issue: a, col: 'doing', done: true } });
    await settle(40);
    expect(ghosts().length).toBe(1);
    src.list = [row('T/A.md', 'doing'), row('T/B.md'), row('RH/C.md', 'doing')].sort((x, y) => (x.path < y.path ? -1 : 1));
    await settle(60);
    expect(ghosts().length).toBe(0);
    say({ v: 'project', view: 'issues', issue: b });
    await settle(60);
    expect(marks()[0]!.closest('[data-card]')!.getAttribute('data-card')).toBe('T/B.md');
    removeAwarenessStates(me, [bia.clientID], 'ws');
    await settle(40);
    expect(marks().length + ghosts().length + live!.people.length).toBe(0);
  });

  it('TestProjectLive_HiddenIssueIsNotHinted: an issue this person cannot see', async () => {
    await open();
    const x = await ref('RH/Secret.md');
    peer({ at: { v: 'project', view: 'board', issue: x, drag: { issue: x, col: 'todo' }, edit: true } });
    peer({ at: { v: 'project', issue: await ref('T/A.md'), drag: { issue: await ref('T/A.md'), col: '"],*,[a="' } } });
    await settle(60);
    expect(marks().length).toBe(1);
    expect(ghosts().length).toBe(0);
    expect(live!.people.length).toBe(2);
    expect(document.body.innerHTML).not.toContain(x);
  });
});
