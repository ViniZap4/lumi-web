// @vitest-environment jsdom
//
// A file dropped on a canvas in Edit uploads to attachments/ and becomes
// a `file` node at the drop point, as one commit (ATTACHMENTS.md).

import { describe, it, expect, afterEach, beforeAll, vi } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';
import CanvasView from './canvas/CanvasView.svelte';
import { memoryLiveText } from '../lib/live-text.ts';
import { setFileHost } from '../lib/attachments/host.ts';
import { fileStore } from '../lib/attachments/store.ts';

let cmp: Record<string, any> | null = null;
let target: HTMLElement;

async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) {
    await tick();
    await new Promise((r) => setTimeout(r, 0));
  }
  flushSync();
}

afterEach(() => {
  if (cmp) unmount(cmp);
  cmp = null;
  target?.remove();
  setFileHost(null);
  vi.restoreAllMocks();
});

describe('canvas file drop', () => {
  // The drop handler loads canvas-drop.ts with a dynamic import; warm it so
  // a cold run under full-suite load resolves it within settle().
  beforeAll(async () => {
    await import('../lib/attachments/canvas-drop.ts');
  });

  it('uploads and adds one file node per file', async () => {
    setFileHost({ vaultID: () => 'v', notePath: () => 'Mapa.canvas' });
    const up = vi.spyOn(fileStore(), 'upload').mockResolvedValue('attachments/foto.png');
    target = document.createElement('div');
    document.body.appendChild(target);
    const doc = memoryLiveText('{"nodes":[],"edges":[]}', true);
    cmp = mount(CanvasView, { target, props: { doc, mode: 'edit', canEdit: true, autofocus: false } });
    await settle();
    const root = target.querySelector('[data-testid="canvas-view"]') as HTMLElement;
    const file = new File(['x'], 'foto.png', { type: 'image/png' });
    const ev = new Event('drop', { bubbles: true, cancelable: true }) as DragEvent;
    Object.assign(ev, { clientX: 300, clientY: 200, dataTransfer: { types: ['Files'], files: [file] } });
    root.dispatchEvent(ev);
    await settle();
    await vi.waitFor(() => expect(up).toHaveBeenCalled());
    await settle();
    expect(ev.defaultPrevented).toBe(true);
    expect(up).toHaveBeenCalledWith('v', 'foto.png', file);
    const json = JSON.parse(doc.read());
    expect(json.nodes).toHaveLength(1);
    expect(json.nodes[0]).toMatchObject({ type: 'file', file: 'attachments/foto.png', width: 320, height: 240 });
  });
});
