// Screenshots of the Kanban board and the canvas (batch 2026-12-02) on the
// owner's "Exemplos" book. Needs the mock with MOCK_EXEMPLOS=1:
//   MOCK_EXEMPLOS=1 node scripts/perf/mock-server.mjs 4791 &
//   node scripts/perf/boards-shots.mjs http://127.0.0.1:4791 <outdir>
import { chromium } from 'playwright-core';
const [BASE = 'http://127.0.0.1:4791', OUT = '.'] = process.argv.slice(2);
const exe = process.env.CHROME || '/Users/vinizap/Library/Caches/ms-playwright/chromium_headless_shell-1181/chrome-mac/headless_shell';
const browser = await chromium.launch({ headless: true, executablePath: exe });

async function openNote(scheme, note, edit) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await page.goto(BASE + '/');
  await page.fill('#lumi-server-url', BASE);
  await page.fill('#lumi-username', 'admin');
  await page.fill('#lumi-password', 'pw');
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-testid=floating-explorer]', { timeout: 15000 });
  await page.goto(`${BASE}/#/b/v1/n/${note}`);
  await page.waitForSelector('[data-testid=structured-note]', { timeout: 15000 });
  await page.waitForTimeout(1200);
  await page.keyboard.press('Escape');
  if (edit) await page.keyboard.press('e');
  await page.waitForTimeout(900);
  return { ctx, page };
}

for (const scheme of ['dark', 'light']) {
  // Board: chips, quiet checkboxes, WIP counts.
  let { ctx, page } = await openNote(scheme, 'quadro', true);
  await page.mouse.move(1300, 800);
  await page.screenshot({ path: `${OUT}/web-board-${scheme}.png` });
  // Hover a card (checkbox shows) + lane menu.
  await page.locator('.kb-card').nth(1).hover();
  await page.locator('.kb-lane').nth(1).locator('.kb-lane-more').click();
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${OUT}/web-board-menu-${scheme}.png` });
  await page.keyboard.press('Escape');
  // Card detail panel.
  await page.locator('.kb-card').filter({ hasText: 'Pesquisa com usuários' }).click({ position: { x: 60, y: 12 } });
  await page.waitForSelector('[data-testid=kanban-card-detail]');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/web-board-detail-${scheme}.png` });
  await page.keyboard.press('Escape');
  // Quick add with inline tokens.
  await page.locator('.kb-lane').nth(1).getByRole('button', { name: '+ Adicionar cartão' }).click();
  await page.keyboard.type('Revisar contrato @{2026-12-03} #p1 #juridico @ana');
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${OUT}/web-board-quickadd-${scheme}.png` });
  await ctx.close();

  // Canvas: Reading (clipped nodes), Edit with the node bar and a marquee.
  ({ ctx, page } = await openNote(scheme, 'mapa', false));
  await page.screenshot({ path: `${OUT}/web-canvas-${scheme}.png` });
  await ctx.close();
  ({ ctx, page } = await openNote(scheme, 'mapa', true));
  await page.locator('.cv-node[data-node-id="quadro"]').click({ position: { x: 30, y: 15 } });
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${OUT}/web-canvas-edit-${scheme}.png` });
  // Zoom out a step so there is empty space right of the board node.
  await page.keyboard.press('_');
  await page.keyboard.press('_');
  await page.waitForTimeout(400);
  const h = await page.locator('.cv-node[data-node-id="quadro"] [data-handle="right"]').boundingBox();
  await page.mouse.move(h.x + 6, h.y + 6);
  await page.mouse.down();
  await page.mouse.move(h.x + 120, h.y + 60, { steps: 8 });
  await page.screenshot({ path: `${OUT}/web-canvas-connect-${scheme}.png` });
  await page.mouse.up();
  await page.waitForSelector('textarea.cv-text-edit:focus');
  await page.keyboard.type('Nova ideia ligada ao quadro');
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${OUT}/web-canvas-new-node-${scheme}.png` });
  await ctx.close();
}
await browser.close();
