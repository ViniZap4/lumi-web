// Kanban end to end (owner 2026-12-01: "o kanban não consegui testar"):
// a board is created from the keyboard (Space n k → the explorer's board
// prompt), opens as a Board, and every edit (add, move by key and by
// drag, toggle, edit) lands in the note text as ranged edits while the
// plugin's settings block survives. Board ⇄ Source switch included.
import type { Page } from '@playwright/test';
import { test, expect, seed, signIn } from './fixtures.ts';

async function noteBody(page: Page, id: string): Promise<string> {
  const r = await page.request.get(`/api/vaults/v1/notes/${id}/content`);
  return ((await r.json()) as { body: string }).body;
}

async function lanes(page: Page): Promise<string[][]> {
  return page.locator('.kb-lane').evaluateAll((ls) =>
    ls.map((l) => [...l.querySelectorAll('.kb-card')].map((c) => (c.textContent ?? '').trim())),
  );
}

test('Space n k creates a board; add, move, toggle, edit and Source all work', async ({ page }) => {
  await seed(page, { motion: 'reduced' });
  await page.goto('/');
  await signIn(page);
  await page.keyboard.press('Escape');

  // Space n k → the explorer opens its prompt in board mode.
  await page.keyboard.press(' ');
  await expect(page.getByTestId('palette')).toBeVisible();
  await page.keyboard.type('nk');
  await expect(page.getByTestId('palette')).toBeHidden();
  const fx = page.getByTestId('floating-explorer');
  await expect(fx.getByText('board name · a/b/name')).toBeVisible();
  await page.keyboard.type('Quadro E2E');
  await page.keyboard.press('Enter');

  await expect.poll(async () => (await page.request.get('/api/vaults/v1/notes/quadro-e2e/content')).ok()).toBe(true);
  const content = await (await page.request.get('/api/vaults/v1/notes/quadro-e2e/content')).json();
  expect(content.frontmatter).toEqual({ 'kanban-plugin': 'board' });
  expect(content.body).toMatch(/^## A fazer\n/);

  // The board mounts under the explorer without stealing its keys: Esc
  // closes the explorer and the board takes the keyboard.
  await expect(page.locator('.kb-lane-title')).toHaveCount(3);
  await page.keyboard.press('Escape');
  await expect(fx).toBeHidden();
  await expect(page.locator('.kb-lane-title')).toHaveText(['A fazer', 'Fazendo', 'Feito']);
  const bar = page.locator('.kb-bar');
  await expect(bar.getByRole('button', { name: 'Edit' })).toBeVisible();

  // Edit mode: add two cards.
  await page.keyboard.press('e');
  for (const t of ['Primeiro', 'Segundo']) {
    await page.keyboard.press('a');
    await page.keyboard.type(t);
    await page.keyboard.press('Enter');
  }
  await expect.poll(() => lanes(page)).toEqual([['Primeiro', 'Segundo'], [], []]);

  // k then L: "Primeiro" moves to Fazendo; x toggles it.
  await page.keyboard.press('k');
  await page.keyboard.press('L');
  await page.keyboard.press('x');
  await expect.poll(() => noteBody(page, 'quadro-e2e')).toContain('## Fazendo\n\n- [x] Primeiro\n');

  // Mouse: drag "Segundo" onto Feito.
  const card = page.locator('.kb-card').filter({ hasText: 'Segundo' });
  const a = (await card.boundingBox())!;
  const b = (await page.locator('.kb-lane').nth(2).boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(a.x + a.width / 2 + ((b.x + b.width / 2 - a.x - a.width / 2) * i) / 12, a.y + a.height / 2 + 20 * (i / 12));
  await page.mouse.up();
  await expect.poll(() => lanes(page)).toEqual([[], ['Primeiro'], ['Segundo']]);

  // Edit a card's text (Enter), then the text has it; settings survive.
  await page.keyboard.press('Enter');
  await page.keyboard.press('End');
  await page.keyboard.type(' editado');
  await page.keyboard.press('Enter');
  await expect.poll(() => noteBody(page, 'quadro-e2e')).toContain('- [ ] Segundo editado');
  expect(await noteBody(page, 'quadro-e2e')).toMatch(/%% kanban:settings\n```\n\{"kanban-plugin":"board"\}\n```\n%%$/);

  // Board ⇄ Source.
  await bar.getByRole('button', { name: 'Source' }).click();
  await expect(page.locator('.cm-content')).toBeVisible();
  await page.getByRole('button', { name: 'Board' }).first().click();
  await expect(page.locator('.kb-lane')).toHaveCount(3);
});
