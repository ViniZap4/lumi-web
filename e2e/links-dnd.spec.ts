// Drag and drop of internal links (owner v0.4.1): a note link dragged
// from the reader onto a pane's edge opens a split there, onto the
// centre of another pane opens it there; the drag carries the lumi type
// and the deep link. Plus the hover card over the reader link.
import { test, expect, seed, signIn, openNote } from './fixtures.ts';

test('a reader link dragged to a pane edge opens a split; the hover card shows', async ({ page }) => {
  await seed(page, { motion: 'reduced' });
  await page.goto('/');
  await signIn(page);
  const tag = Date.now().toString(36);
  const target = `Alvo ${tag}`;
  const tr = await page.request.post('/api/vaults/v1/notes', { data: { title: target, body: '# Alvo\n\ncorpo do alvo\n' } });
  const tid = ((await tr.json()) as { id: string; path?: string }).id;
  const tn = (await (await page.request.get(`/api/vaults/v1/notes/${tid}`)).json()) as { path: string };
  const src = `Origem ${tag}`;
  await page.request.post('/api/vaults/v1/notes', { data: { title: src, body: `# Origem\n\nveja [o alvo](</${tn.path}>) aqui\n` } });
  await page.reload();
  await page.waitForSelector('[data-testid=floating-explorer], [data-testid=home-view], [data-testid=md-body]', { timeout: 15_000 });
  await openNote(page, src);
  const link = page.locator('[data-testid=md-body] a', { hasText: 'o alvo' });
  await expect(link).toBeVisible();

  // Hover card after the delay (opening a note quiets cards for 700 ms).
  await page.waitForTimeout(800);
  await link.hover();
  await expect(page.locator('#lumi-hover-card')).toBeVisible({ timeout: 3000 });
  await page.mouse.move(5, 5);
  await page.keyboard.press('Escape');

  // The payload on dragstart.
  const types = await link.evaluate((a) => {
    const dt = new DataTransfer();
    a.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
    const out = { types: [...dt.types], uri: dt.getData('text/uri-list'), lumi: dt.getData('application/x-lumi-link') };
    a.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt }));
    return out;
  });
  expect(types.types).toContain('application/x-lumi-link');
  expect(types.uri).toContain(`#/b/`);
  expect(JSON.parse(types.lumi)).toMatchObject({ note: tid });

  // Drag to the stage's right edge: a split opens with the target note.
  const stage = page.getByTestId('stage');
  const box = (await stage.boundingBox())!;
  await link.dragTo(stage, { targetPosition: { x: box.width - 20, y: box.height / 2 } });
  await expect(page.locator('[data-leaf]')).toHaveCount(2, { timeout: 5000 });
  await expect(page.getByText('corpo do alvo')).toBeVisible();
});

test('a Live editor link mark drags out to a pane edge; a click still places the cursor', async ({ page }) => {
  await seed(page, { motion: 'reduced' });
  await page.goto('/');
  await signIn(page);
  const tag = Date.now().toString(36);
  const target = `Alvo ${tag}`;
  const tr = await page.request.post('/api/vaults/v1/notes', { data: { title: target, body: '# Alvo\n\ncorpo do alvo\n' } });
  const tid = ((await tr.json()) as { id: string }).id;
  const tn = (await (await page.request.get(`/api/vaults/v1/notes/${tid}`)).json()) as { path: string };
  const src = `Origem ${tag}`;
  await page.request.post('/api/vaults/v1/notes', { data: { title: src, body: `# Origem\n\nveja [o alvo](</${tn.path}>) aqui\n\nfim\n` } });
  await page.reload();
  await page.waitForSelector('[data-testid=floating-explorer], [data-testid=home-view], [data-testid=md-body]', { timeout: 15_000 });
  await openNote(page, src);
  await page.getByRole('button', { name: 'Editar', exact: true }).first().click();
  const mark = page.locator('.cm-editor [data-lp-note]').first();
  await expect(mark).toBeVisible({ timeout: 10_000 });
  const before = await page.locator('.cm-content').textContent();
  // A plain click (no drag) still places the cursor: the line shows its source.
  await page.locator('.cm-line', { hasText: 'fim' }).click();
  await mark.click();
  await expect(page.locator('.cm-line', { hasText: 'veja' })).toContainText('](');
  await expect.poll(() => page.evaluate(() => getSelection()?.anchorNode?.textContent)).toBe('o alvo');
  await expect(page.locator('[data-leaf]')).toHaveCount(1);
  // With the cursor elsewhere the link is a mark again, and drags out.
  await page.locator('.cm-line', { hasText: 'fim' }).click();
  await expect(mark).toBeVisible();
  const stage = page.getByTestId('stage');
  const box = (await stage.boundingBox())!;
  await mark.dragTo(stage, { targetPosition: { x: 15, y: box.height / 2 } });
  await expect(page.locator('[data-leaf]')).toHaveCount(2, { timeout: 5000 });
  // The drag never wrote into the source note.
  expect(await page.locator('.cm-content').first().textContent()).toBe(before);
});
