// @vitest-environment jsdom
//
// The question about notes a restored server lacks: nothing is sent until a
// button says so, a failure is told, and focus stays in the question.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';

vi.mock('../lib/books.svelte.ts', () => ({ books: { active: { vault_id: 'v1' }, bookForVault: () => null } }));
vi.mock('../lib/notes.svelte.ts', () => ({ notes: { refresh: vi.fn(async () => {}) } }));

import LackingNotes from './LackingNotes.svelte';
import { offline } from '../lib/offline.svelte.ts';

let target: HTMLElement;
let cmp: Record<string, unknown>;
const lack = (noteID: string, vaultID = 'v1', scope = 's') => ({ noteID, title: `Nota ${noteID}`, vaultID, scope });
const button = (label: string) => [...target.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === label)!;

beforeEach(() => {
  vi.spyOn(offline, 'scopeForVault').mockReturnValue('s');
  offline.lacks = [lack('a'), lack('b'), lack('other-book', 'v2'), lack('other-account', 'v1', 'x')];
  target = document.body.appendChild(document.createElement('div'));
  cmp = mount(LackingNotes, { target });
  flushSync();
});
afterEach(() => {
  void unmount(cmp);
  target.remove();
  vi.restoreAllMocks();
});

describe('notes a restored server lacks', () => {
  it('asks only about the open book and its account', () => {
    expect([...target.querySelectorAll('.title')].map((e) => e.textContent)).toEqual(['Nota a', 'Nota b']);
  });

  it('sends the one asked for, then the next button has the focus', async () => {
    const send = vi.spyOn(offline, 'sendAsNew').mockImplementation(async (l) => {
      offline.lacks = offline.lacks.filter((x) => x.noteID !== l.noteID);
      return { kind: 'sent' };
    });
    button('Enviar como nota nova: Nota a').focus();
    button('Enviar como nota nova: Nota a').click();
    await vi.waitFor(() => expect(document.activeElement).toBe(button('Enviar como nota nova: Nota b')));
    expect(send.mock.calls.map((c) => c[0].noteID)).toEqual(['a']);
  });

  it('a failure is told and the note stays in the question', async () => {
    vi.spyOn(offline, 'sendAsNew').mockRejectedValue(new Error('x'));
    button('Enviar como nota nova: Nota a').click();
    await vi.waitFor(() => expect(target.querySelector('[role=alert]')?.textContent).toContain('A nota não foi enviada'));
    expect(target.querySelectorAll('.title')).toHaveLength(2);
  });

  it('another folder is named and asked about first; Esc says no and gives the focus back', async () => {
    const send = vi.spyOn(offline, 'sendAsNew').mockImplementation(async (_l, to) => (to === undefined ? { kind: 'ask', folder: '' } : { kind: 'sent' }));
    const ask = () => target.querySelector<HTMLElement>('[data-testid=lacking-ask]');
    button('Enviar como nota nova: Nota a').click();
    await vi.waitFor(() => expect(document.activeElement?.textContent).toContain('raiz do livro'));
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(document.activeElement).toBe(button('Enviar como nota nova: Nota a')));
    expect(ask()).toBeNull();
    button('Enviar como nota nova: Nota a').click();
    await vi.waitFor(() => expect(ask()).not.toBeNull());
    expect(send.mock.calls.every((c) => c[1] === undefined)).toBe(true);
    button('Enviar para a raiz do livro').click();
    await vi.waitFor(() => expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ noteID: 'a' }), ''));
    await vi.waitFor(() => expect(ask()).toBeNull());
  });

  it('the folder it was in is named, and who may read it there', async () => {
    let missing = false;
    vi.spyOn(offline, 'sendAsNew').mockImplementation(async () => ({ kind: 'ask', folder: 'RH', missing }));
    button('Enviar como nota nova: Nota a').click();
    await vi.waitFor(() => expect(document.activeElement?.textContent).toBe('Enviar a nota para a pasta RH? Quem lê o livro pode ler a nota ali.'));
    missing = true;
    button('Enviar como nota nova: Nota b').click();
    await vi.waitFor(() => expect(document.activeElement?.textContent).toContain('O servidor não tem mais a pasta RH.'));
  });

  it('a refused folder is told, also when that was the last note; "Fechar" has the focus', async () => {
    offline.lacks = [lack('a')];
    vi.spyOn(offline, 'sendAsNew').mockImplementation(async () => {
      offline.lacks = [];
      return { kind: 'hidden', folder: 'RH' };
    });
    flushSync();
    button('Enviar como nota nova: Nota a').focus();
    button('Enviar como nota nova: Nota a').click();
    await vi.waitFor(() => expect(target.querySelector('[role=alert]')?.textContent).toContain('recusa a pasta RH'));
    await vi.waitFor(() => expect(document.activeElement).toBe(button('Fechar')));
    button('Fechar').click();
    flushSync();
    expect(target.querySelector('[data-testid=lacking-notes]')).toBeNull();
  });

  it('too large is told as that', async () => {
    vi.spyOn(offline, 'sendAsNew').mockResolvedValue({ kind: 'large' });
    button('Enviar como nota nova: Nota a').click();
    await vi.waitFor(() => expect(target.querySelector('[role=alert]')?.textContent).toContain('grande demais'));
    expect(target.querySelector('[data-testid=lacking-ask]')).toBeNull();
  });

  it('"Agora não" closes it', () => {
    button('Agora não').click();
    flushSync();
    expect(target.querySelector('[data-testid=lacking-notes]')).toBeNull();
  });
});
