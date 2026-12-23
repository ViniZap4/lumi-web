// @vitest-environment jsdom
//
// The reader's real paths to the conversation sheet (SPEC-KEYMAP §4.12):
// `C` through the shell keymap (context `reader`, action `comment`, which
// VaultHomeView's command runner turns into convCommand({compose})) and
// `Space v c` through the palette's leader table. Both reach the line of
// the active pane.

import { describe, it, expect, afterEach, vi } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';

vi.mock('../../lib/projects2/comments-client.ts', () => ({
  commentOp: vi.fn(async () => ({ ok: true, result: { threads: [] } })),
  flushPendingComments: async () => 0,
  unverifiedIn: async () => new Set(),
}));
vi.mock('../../lib/offline.svelte.ts', () => ({ offline: { scopeForVault: () => 'srv|u1' } }));
vi.mock('../../lib/props/sources.ts', () => ({ bookMembers: async () => [] }));

import ConversationLine from './ConversationLine.svelte';
import { ShellKeymap } from '../../lib/shell-keymap.ts';
import { convCommand } from '../../lib/conv-event.ts';
import { leaderCommand } from '../../lib/palette.ts';
import { paletteCommands } from '../../views/vault/palette-commands.ts';

const EP = Element.prototype as any;
EP.animate = () => ({ cancel() {}, finish() {}, play() {}, finished: Promise.resolve(), onfinish: null });
EP.getAnimations ??= () => [];
EP.scrollIntoView ??= () => {};

const BODY = '# Nota\n\n## Comentários\n\n> [!comment] @ana · 2026-12-10 10:00 ^c1\n> oi\n';
let cmp: Record<string, any> | null = null;
let leaf: HTMLElement;
afterEach(() => {
  if (cmp) unmount(cmp);
  cmp = null;
  leaf?.remove();
});
async function mountLine(): Promise<void> {
  leaf = document.createElement('div');
  leaf.dataset.leaf = 'l1';
  leaf.className = 'active';
  document.body.appendChild(leaf);
  cmp = mount(ConversationLine, { target: leaf, props: { vaultID: 'v1', noteID: 'n1', body: BODY, me: 'vini', readOnly: false } });
  flushSync();
}
async function until(sel: string): Promise<HTMLElement> {
  for (let i = 0; i < 200; i++) {
    const el = leaf.querySelector<HTMLElement>(sel);
    if (el) {
      await tick();
      flushSync();
      return el;
    }
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error('never appeared: ' + sel);
}

/** A workspace stand-in: every member is a no-op; the pane is a note. */
function fakeWorkspace(): any {
  const fn: any = new Proxy(function () {}, {
    get: (_t, k) => (k === Symbol.iterator ? undefined : k === 'then' ? undefined : fn),
    apply: () => undefined,
  });
  return new Proxy({}, { get: (_t, k) => (k === 'pane' ? 'note' : k === 'primaryViews' ? [] : fn) });
}

describe('the reader reaches the conversation sheet', () => {
  it('`C` in the reader is the comment action, and it opens the composer', async () => {
    const km = new ShellKeymap();
    expect(km.feed({ key: 'C', ctrlKey: false, metaKey: false, altKey: false, shiftKey: true } as any, 'reader', false)).toEqual({ kind: 'comment' });
    await mountLine();
    expect(convCommand({ compose: true })).toBe(true); // what the runner does with `comment`
    await until('[data-testid="conv-sheet"] textarea');
  });
  it('`Space v c` is the palette leader that toggles the sheet', async () => {
    const cmds = paletteCommands(fakeWorkspace());
    expect(leaderCommand(cmds, 'vp')?.id).toBe('issue.props.toggle');
    const vc = leaderCommand(cmds, 'vc');
    expect(vc?.id).toBe('comment.sheet.toggle');
    await mountLine();
    vc!.run();
    await until('[data-testid="conv-sheet"]');
  });
});
