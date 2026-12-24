// @vitest-environment jsdom
//
// The conversation line and sheet (SPEC-QUADRO-VIVO §10.5, SPEC-KEYMAP
// §4.12 `comments`): the line summarises, the sheet opens in its place
// with one keyboard cursor, writes are one `comment.*` op, the draft is
// kept per device and Esc returns focus where it came from.

import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';

const calls: { op: string; args: Record<string, unknown> }[] = [];
vi.mock('../../lib/projects2/comments-client.ts', () => ({
  commentOp: vi.fn(async (_v: string, _n: string, op: string, args: Record<string, unknown>) => {
    calls.push({ op, args });
    return { ok: true, changeset: 'cs1', result: op === 'comment.list' ? { threads: [] } : { id: 'c9' } };
  }),
  pendingFor: () => [],
  flushPendingComments: async () => 0,
  unverifiedIn: async () => new Set(),
  retryPendingComment: async () => 0,
}));
vi.mock('../../lib/offline.svelte.ts', () => ({ offline: { scopeForVault: () => 'srv|u1' } }));
vi.mock('../../lib/props/sources.ts', () => ({ bookMembers: async () => [{ username: 'ana', name: 'Ana' }] }));
vi.mock('../../lib/headless-undo.ts', () => ({ offerUndo: () => {}, undoChangeset: async () => {} }));

import ConversationLine from './ConversationLine.svelte';
import { draftOf, markSeen } from '../../lib/conv-local.ts';

const EP = Element.prototype as any;
EP.animate = () => ({ cancel() {}, finish() {}, play() {}, finished: Promise.resolve(), onfinish: null });
EP.getAnimations ??= () => [];
EP.scrollIntoView ??= () => {};

const BODY = ['# Nota', '', 'Texto.', '', '## Comentários', '', '> [!comment] @ana · 2026-12-10 10:00 ^c1', '> Revisar o roteiro', ''].join('\n');

let cmp: Record<string, any> | null = null;
let target: HTMLElement;
async function settle(): Promise<void> {
  for (let i = 0; i < 4; i++) {
    await tick();
    await new Promise((r) => setTimeout(r, 10));
  }
  flushSync();
}
/** The sheet is a lazy chunk: wait until it is on screen. */
async function until(sel: string): Promise<HTMLElement> {
  for (let i = 0; i < 200; i++) {
    const el = target.querySelector<HTMLElement>(sel);
    if (el) {
      await settle();
      return el;
    }
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error('never appeared: ' + sel);
}
function key(el: Element, k: string, o: KeyboardEventInit = {}) {
  el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o }));
  flushSync();
}
async function open(body = BODY, extra: Record<string, unknown> = {}) {
  target = document.createElement('div');
  document.body.appendChild(target);
  const before = document.createElement('button');
  target.appendChild(before);
  before.focus();
  cmp = mount(ConversationLine, { target, props: { vaultID: 'v1', noteID: 'n1', body, me: 'vini', readOnly: false, ...extra } });
  await settle();
  return { before, q: (s: string) => target.querySelector<HTMLElement>(s) };
}
beforeEach(() => {
  localStorage.clear();
  calls.length = 0;
});
afterEach(() => {
  if (cmp) unmount(cmp);
  cmp = null;
  target?.remove();
});

describe('the conversation line', () => {
  it('summarises the threads; nothing to say leaves only the hint', async () => {
    const { q } = await open();
    expect(q('[data-testid="conv-line"]')?.textContent).toContain('1 conversa');
    expect(q('[data-testid="conv-line"]')?.textContent).toContain('@ana');
    expect(q('[data-testid="conv-unread"]')).toBeNull(); // first visit: the marker is set, no dot
    unmount(cmp!);
    cmp = null;
    target.remove();
    const empty = await open('# Nota\n\nTexto.');
    expect(empty.q('[data-testid="conv-line"]')?.textContent).toContain('comentar · C');
  });

  it('shows the dot for activity after the marker', async () => {
    markSeen('srv|u1', 'v1', 'n1', '2026-12-09 08:00');
    const { q } = await open();
    expect(q('[data-testid="conv-unread"]')).not.toBeNull();
  });
});

describe('the conversation sheet', () => {
  it('opens in place, walks list → thread → back, resolves with x, Esc returns focus', async () => {
    const { before, q } = await open();
    q('[data-testid="conv-line"]')!.click();
    const sheet = await until('[data-testid="conv-sheet"]');
    expect(document.activeElement).toBe(sheet);
    expect(q('[data-testid="conv-thread"]')?.textContent).toContain('Revisar o roteiro');
    key(sheet, 'Enter');
    await settle();
    expect(q('[data-cid="c1"]')?.textContent).toContain('Revisar o roteiro');
    key(sheet, 'x');
    await settle();
    expect(calls.find((c) => c.op === 'comment.resolve')?.args).toEqual({ id: 'c1' });
    key(sheet, 'h');
    await settle();
    expect(q('[data-testid="conv-thread"]')).not.toBeNull();
    key(sheet, 'Escape');
    await settle();
    expect(q('[data-testid="conv-sheet"]')).toBeNull();
    expect(document.activeElement).toBe(before);
  });

  it('C composes; an empty send writes nothing; ⌘⏎ sends one comment.add; Esc keeps the draft', async () => {
    const { q } = await open();
    q('[data-testid="conv-line"]')!.click();
    key(await until('[data-testid="conv-sheet"]'), 'C');
    await settle();
    const ta = target.querySelector<HTMLTextAreaElement>('[data-testid="conv-composer"]')!;
    expect(document.activeElement).toBe(ta);
    key(ta, 'Enter', { metaKey: true });
    await settle();
    expect(calls.some((c) => c.op === 'comment.add')).toBe(false);
    ta.value = 'Pronto para revisar';
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    key(ta, 'Escape');
    await settle();
    expect(draftOf('srv|u1', 'v1', 'n1').text).toBe('Pronto para revisar');
    key(q('[data-testid="conv-sheet"]')!, 'C');
    await settle();
    const ta2 = target.querySelector<HTMLTextAreaElement>('[data-testid="conv-composer"]')!;
    expect(ta2.value).toBe('Pronto para revisar');
    key(ta2, 'Enter', { ctrlKey: true, metaKey: true });
    await settle();
    expect(calls.find((c) => c.op === 'comment.add')?.args).toEqual({ body: 'Pronto para revisar' });
    expect(draftOf('srv|u1', 'v1', 'n1').text).toBe('');
  });
});

describe('the sheet and its host', () => {
  it("a link in a comment goes to the host's router (wikilinks, .md)", async () => {
    const links: string[] = [];
    const body = BODY.replace('> Revisar o roteiro', '> Ver [roteiro](Roteiro.md)');
    const { q } = await open(body, { onlink: (href: string, e: MouseEvent) => (links.push(href), e.preventDefault()) });
    q('[data-testid="conv-line"]')!.click();
    const sheet = await until('[data-testid="conv-sheet"]');
    key(sheet, 'Enter');
    await settle();
    const a = sheet.querySelector<HTMLAnchorElement>('.mb a[href]')!;
    expect(a).not.toBeNull();
    a.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(links).toEqual(['Roteiro.md']);
  });
  it('a read-only book says so in the sheet', async () => {
    const { q } = await open(BODY, { readOnly: true });
    q('[data-testid="conv-line"]')!.click();
    await until('[data-testid="conv-sheet"]');
    expect(q('[data-testid="conv-readonly"]')?.textContent).toContain('Somente leitura');
  });
  it('Tab stays in the composer; a click on a button keeps the focus', async () => {
    const { q } = await open();
    q('[data-testid="conv-line"]')!.click();
    key(await until('[data-testid="conv-sheet"]'), 'C');
    await settle();
    const ta = q('[data-testid="conv-sheet"] textarea')!;
    expect(document.activeElement).toBe(ta);
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    ta.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(true);
    const md = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    q('[data-testid="conv-send"]')!.dispatchEvent(md);
    expect(md.defaultPrevented).toBe(true);
  });

  it('A-116: x held resolves once; j goes on', async () => {
    const { q } = await open();
    q('[data-testid="conv-line"]')!.click();
    const sheet = await until('[data-testid="conv-sheet"]');
    key(sheet, 'x');
    for (let i = 0; i < 8; i++) {
      key(sheet, 'x', { repeat: true });
      await settle();
    }
    expect(calls.filter((c) => /resolve|reopen/.test(c.op))).toHaveLength(1);
    const e = new KeyboardEvent('keydown', { key: 'C', repeat: true, bubbles: true, cancelable: true });
    sheet.dispatchEvent(e);
    await settle();
    expect(q('[data-testid="conv-composer"]')).toBeNull();
  });
});
