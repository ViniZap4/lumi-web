// @vitest-environment jsdom
//
// The empty canvas (owner report 2026-12-01, "como que interage aqui"):
// a calm centred message per mode and role, an Editar button in
// Reading, and a double-click on empty space that enters Edit (Reading)
// or creates a card there (Edit). Mac parity: CanvasEmptyState.

import { describe, it, expect, afterEach } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';
import CanvasView from './canvas/CanvasView.svelte';
import { memoryLiveText } from '../lib/live-text.ts';
import type { StructuredMode } from '../lib/structured-mode.svelte.ts';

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
});

async function mountCanvas(o: { text?: string; mode?: StructuredMode; editable?: boolean; canEdit?: boolean } = {}) {
  target = document.createElement('div');
  document.body.appendChild(target);
  const doc = memoryLiveText(o.text ?? '{}', o.editable ?? true);
  const modes: StructuredMode[] = [];
  cmp = mount(CanvasView, {
    target,
    props: { doc, mode: o.mode ?? 'read', canEdit: o.canEdit ?? true, onmode: (m: StructuredMode) => modes.push(m), autofocus: false },
  });
  await settle();
  const root = target.querySelector('[data-testid="canvas-view"]') as HTMLElement;
  return { doc, modes, root, empty: () => target.querySelector('[data-testid="canvas-empty"]') as HTMLElement | null };
}

function dbl(el: Element): void {
  el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, clientX: 200, clientY: 200 }));
  flushSync();
}

describe('empty canvas', () => {
  it('Reading, writable: says how to edit and offers Editar', async () => {
    const { empty, modes } = await mountCanvas();
    const el = empty()!;
    expect(el.dataset.state).toBe('reading');
    expect(el.textContent).toContain('Canvas vazio');
    expect(el.textContent).toContain('para editar');
    (el.querySelector('[data-testid="canvas-empty-edit"]') as HTMLButtonElement).click();
    expect(modes).toEqual(['edit']);
  });

  it('Edit: the create hints, no button', async () => {
    const { empty } = await mountCanvas({ mode: 'edit' });
    const el = empty()!;
    expect(el.dataset.state).toBe('edit');
    expect(el.textContent).toContain('cria um cartão');
    expect(el.querySelector('button')).toBeNull();
  });

  it('read-only (viewer or no live doc): the title only', async () => {
    for (const o of [{ editable: false }, { canEdit: false }]) {
      const { empty, root, modes, doc } = await mountCanvas(o);
      const el = empty()!;
      expect(el.dataset.state).toBe('readonly');
      expect(el.textContent?.trim()).toBe('Canvas vazio');
      dbl(root);
      expect(modes).toEqual([]);
      expect(doc.read()).toBe('{}');
      unmount(cmp!);
      cmp = null;
      target.remove();
    }
  });

  it('no message with nodes or invalid JSON', async () => {
    let c = await mountCanvas({ text: '{"nodes":[{"id":"a","type":"text","text":"A","x":0,"y":0,"width":100,"height":40}],"edges":[]}' });
    expect(c.empty()).toBeNull();
    unmount(cmp!);
    cmp = null;
    target.remove();
    c = await mountCanvas({ text: '{oops' });
    expect(c.empty()).toBeNull();
  });
});

describe('double-click on empty space', () => {
  it('Reading: enters Edit (writable), never writes', async () => {
    const { root, modes, doc } = await mountCanvas();
    dbl(root);
    expect(modes).toEqual(['edit']);
    expect(doc.read()).toBe('{}');
  });

  it('Edit: creates a text card there', async () => {
    const { root, doc } = await mountCanvas({ mode: 'edit' });
    dbl(root);
    await settle();
    expect(target.querySelector('textarea.cv-text-edit')).not.toBeNull();
    void doc;
  });
});
