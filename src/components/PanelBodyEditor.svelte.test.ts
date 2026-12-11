// @vitest-environment jsdom
//
// The side panel's body editor (SPEC-QUADRO-VIVO §11): a draft of the body
// without its trailing comments; ⌘⏎ saves it as the smallest ranged edit
// on the pooled session's Y.Text below the frontmatter; Esc cancels and
// releases the session.

import { describe, it, expect, afterEach, vi } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';
import * as Y from 'yjs';

const doc = new Y.Doc();
const ytext = doc.getText('t');
const release = vi.fn();
const session = { vaultID: 'v', noteID: 'n', ytext, undoManager: { addTrackedOrigin: vi.fn() }, editable: true, stopped: false, lineageConflict: null };
vi.mock('../lib/editor-boot.ts', () => ({
  acquireEditorSession: vi.fn(async () => session),
  editorPool: { release: (...a: unknown[]) => release(...a) },
}));

import PanelBodyEditor from './PanelBodyEditor.svelte';
import { panel } from '../lib/panel.svelte.ts';

let cmp: Record<string, any> | null = null;
let target: HTMLElement;
async function settle(): Promise<void> {
  for (let i = 0; i < 4; i++) {
    await tick();
    await new Promise((r) => setTimeout(r, 0));
  }
  flushSync();
}
afterEach(() => {
  if (cmp) unmount(cmp);
  cmp = null;
  target?.remove();
  release.mockClear();
});

async function open(readOnly = false) {
  ytext.delete(0, ytext.length);
  ytext.insert(0, '---\ntitle: X\n---\n# X\n\nhello world\n');
  target = document.createElement('div');
  document.body.appendChild(target);
  cmp = mount(PanelBodyEditor, { target, props: { vaultID: 'v', noteID: 'n', body: '# X\n\nhello world\n', readOnly } });
  await settle();
}

describe('PanelBodyEditor', () => {
  it('reads rendered; the draft saves on ⌘⏎ as one ranged edit under the frontmatter', async () => {
    await open();
    expect(target.querySelector('[data-testid="panel-body"]')?.textContent).toContain('hello world');
    panel.bodyEdit++;
    await settle();
    const area = target.querySelector<HTMLTextAreaElement>('textarea')!;
    expect(area.value).toBe('# X\n\nhello world\n');
    const updates: Uint8Array[] = [];
    const on = (u: Uint8Array) => updates.push(u);
    doc.on('update', on);
    area.value = '# X\n\nhello brave world\n';
    area.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    // Typing is a draft: nothing reaches the CRDT until ⌘⏎.
    expect(updates).toHaveLength(0);
    area.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true, cancelable: true }));
    await settle();
    doc.off('update', on);
    expect(ytext.toString()).toBe('---\ntitle: X\n---\n# X\n\nhello brave world\n');
    expect(updates).toHaveLength(1);
    expect(target.querySelector('textarea')).toBeNull();
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('leaves the trailing comments out of the editor and keeps them on save', async () => {
    await open();
    ytext.insert(ytext.length, '\n## Comentários\n\n> [!comment] @a · 2026-12-07 21:02 ^c1\n> oi\n');
    panel.bodyEdit++;
    await settle();
    const area = target.querySelector<HTMLTextAreaElement>('textarea')!;
    expect(area.value).toBe('# X\n\nhello world');
    area.value = '# X\n\nhello world!';
    area.dispatchEvent(new Event('input', { bubbles: true }));
    area.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }));
    await settle();
    expect(ytext.toString()).toBe('---\ntitle: X\n---\n# X\n\nhello world!\n\n## Comentários\n\n> [!comment] @a · 2026-12-07 21:02 ^c1\n> oi\n');
  });

  it('Esc cancels: nothing is written and the session is released', async () => {
    await open();
    panel.bodyEdit++;
    await settle();
    const area = target.querySelector<HTMLTextAreaElement>('textarea')!;
    area.value = 'gone';
    area.dispatchEvent(new Event('input', { bubbles: true }));
    area.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await settle();
    expect(target.querySelector('textarea')).toBeNull();
    expect(ytext.toString()).toBe('---\ntitle: X\n---\n# X\n\nhello world\n');
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('a read-only book never opens an area', async () => {
    await open(true);
    panel.bodyEdit++;
    await settle();
    expect(target.querySelector('textarea')).toBeNull();
  });
});
