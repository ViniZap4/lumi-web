// Canvas editing (batch 2026-12-02, owner #11/#19: "não muito amigável"):
// node content never paints outside its box, a side handle dropped on
// empty space creates a node + edge in one transaction (one undo step),
// a drag on empty space in Edit is a marquee, moves snap to 20.
import type { Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect, seed, signIn } from './fixtures.ts';

const FIX = path.join(path.dirname(fileURLToPath(import.meta.url)), '../scripts/perf/fixtures/exemplos');
const MAPA = fs.readFileSync(path.join(FIX, 'Mapa.canvas'), 'utf8');

async function freshCanvas(page: Page): Promise<string> {
  // The board the canvas embeds as a file node (taller than its box).
  await page.request.post('/api/vaults/v1/notes', { data: { title: 'Projetos/Quadro do projeto', body: fs.readFileSync(path.join(FIX, 'Quadro do projeto.md'), 'utf8') } });
  const title = `Mapa ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const r = await page.request.post('/api/vaults/v1/notes', { data: { title, kind: 'canvas', body: MAPA } });
  return ((await r.json()) as { id: string }).id;
}
async function body(page: Page, id: string): Promise<{ nodes: { id: string; x: number; y: number; text?: string }[]; edges: { fromNode: string; toNode: string }[] }> {
  const r = await page.request.get(`/api/vaults/v1/notes/${encodeURIComponent(id)}/content`);
  return JSON.parse(((await r.json()) as { body: string }).body);
}
async function open(page: Page, edit: boolean): Promise<string> {
  await seed(page, { motion: 'reduced' });
  const id = await freshCanvas(page);
  await page.goto('/');
  await signIn(page);
  await page.goto(`/#/b/v1/n/${encodeURIComponent(id)}`);
  await expect(page.locator('.cv-node[data-node-id="titulo"]')).toBeVisible();
  await page.keyboard.press('Escape');
  if (edit) {
    await page.keyboard.press('e');
    await expect(page.getByRole('button', { name: 'Texto' })).toBeEnabled();
  }
  // Let the opening reveal and view transition finish.
  await page.waitForTimeout(600);
  return id;
}

test('file and text node content stays inside the node box (#11, #19)', async ({ page }) => {
  await open(page, false);
  const spill = await page.locator('.cv-node').evaluateAll((ns) =>
    ns.flatMap((n) => {
      const r = n.getBoundingClientRect();
      const b = n.querySelector('.cv-body');
      if (!b) return [];
      const br = b.getBoundingClientRect();
      return br.bottom > r.bottom + 1 || br.right > r.right + 1 ? [(n as HTMLElement).dataset.nodeId] : [];
    }),
  );
  expect(spill).toEqual([]);
  // The board file node is taller than its box: it is clipped with a fade.
  await expect(page.locator('.cv-node[data-node-id="quadro"] .cv-body')).toHaveAttribute('data-clip', '');
});

test('a handle dropped on empty space makes a node + edge in one undo step; marquee; snap', async ({ page }) => {
  const id = await open(page, true);
  const before = await body(page, id);

  // Select "nota-solta", drag its right handle to empty space.
  const n = page.locator('.cv-node[data-node-id="nota-solta"]');
  await n.click({ position: { x: 20, y: 60 } });
  const h = (await n.locator('[data-handle="right"]').boundingBox())!;
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 6; i++) await page.mouse.move(h.x + 6 + i * 30, h.y + 6);
  await page.mouse.up();
  const ta = page.locator('textarea.cv-text-edit');
  await expect(ta).toBeFocused();
  // Nothing is written until the text is done.
  expect((await body(page, id)).nodes.length).toBe(before.nodes.length);
  await ta.fill('Próximo passo');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await body(page, id)).nodes.length).toBe(before.nodes.length + 1);
  const after = await body(page, id);
  const made = after.nodes.find((x) => x.text === 'Próximo passo')!;
  expect(made.x % 20).toBe(0);
  expect(after.edges.some((e) => e.fromNode === 'nota-solta' && e.toNode === made.id)).toBe(true);
  // One undo removes both.
  await page.keyboard.press('Escape');
  await page.keyboard.press('u');
  await expect.poll(async () => (await body(page, id)).nodes.length).toBe(before.nodes.length);
  expect((await body(page, id)).edges.length).toBe(before.edges.length);

  // Marquee over the two bottom cards selects both.
  const site = (await page.locator('.cv-node[data-node-id="site"]').boundingBox())!;
  const solta = (await n.boundingBox())!;
  await page.mouse.move(site.x - 12, site.y - 12);
  await page.mouse.down();
  await page.mouse.move(solta.x + 40, solta.y + 40, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator('.cv-node.sel')).toHaveCount(2);

  // A move snaps to the 20 grid.
  await page.keyboard.press('Escape');
  const t = (await page.locator('.cv-node[data-node-id="titulo"]').boundingBox())!;
  await page.mouse.move(t.x + 60, t.y + 40);
  await page.mouse.down();
  await page.mouse.move(t.x + 60 + 37, t.y + 40 + 13, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await body(page, id)).nodes.find((x) => x.id === 'titulo')!.x).not.toBe(0);
  const moved = (await body(page, id)).nodes.find((x) => x.id === 'titulo')!;
  expect(moved.x % 20).toBe(0);
  expect(moved.y % 20).toBe(0);
});
