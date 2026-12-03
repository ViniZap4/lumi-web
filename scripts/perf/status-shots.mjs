// Screenshots of task statuses (SPEC-PROJECTS §2, batch 2026-12-03):
// the reader, Live Preview, the status picker, a sprint board's cards
// and the Tarefas settings tab, dark/light, wide and phone width.
// Needs the mock with MOCK_PM=1:
//   MOCK_PM=1 node scripts/perf/mock-server.mjs 4795 &
//   node scripts/perf/status-shots.mjs http://127.0.0.1:4795 <outdir>
import { chromium } from 'playwright-core';
const [BASE = 'http://127.0.0.1:4795', OUT = '.'] = process.argv.slice(2);
const exe = process.env.CHROME || '/Users/vinizap/Library/Caches/ms-playwright/chromium_headless_shell-1181/chrome-mac/headless_shell';
const browser = await chromium.launch({ headless: true, executablePath: exe });

async function session(scheme, width) {
  const ctx = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, colorScheme: scheme, reducedMotion: 'reduce', locale: 'pt-BR' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error('[page]', e.message));
  await page.goto(BASE + '/');
  await page.fill('#lumi-server-url', BASE);
  await page.fill('#lumi-username', 'admin');
  await page.fill('#lumi-password', 'pw');
  await page.keyboard.press('Enter');
  // Signing in lands on Início; the shots open notes by deep link.
  await page.waitForSelector('[data-testid=home-today], [data-testid=floating-explorer]', { timeout: 15000 });
  await page.waitForTimeout(500);
  return { ctx, page };
}

async function open(page, note, sel) {
  await page.goto(`${BASE}/#/b/v1/n/${note}`);
  await page.waitForSelector(sel, { timeout: 15000 });
  await page.waitForTimeout(900);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
}

for (const width of [1440, 390]) {
  for (const scheme of ['dark', 'light']) {
    const tag = `${scheme}-${width}`;
    let { ctx, page } = await session(scheme, width);
    // Reader.
    await open(page, 'marca-es', '[data-testid=md-body] .md-st');
    await page.screenshot({ path: `${OUT}/web-status-reader-${tag}.png` });
    // Picker: right-click the "Feito e importante" marker.
    const box = page.locator('[data-testid=md-body] li').filter({ hasText: 'Feito e importante' }).locator('.md-task').first();
    await box.click({ button: 'right' });
    await page.waitForSelector('[data-testid=status-picker]');
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${OUT}/web-status-picker-${tag}.png` });
    await page.keyboard.press('Escape');
    // A click advances "A fazer" → "Feito" (task.setStatus through the executor).
    await page.locator('[data-testid=md-body] li.md-task-item').first().locator('.md-task').first().click();
    await page.waitForTimeout(600);
    // Live Preview.
    await page.keyboard.press('i');
    await page.waitForSelector('.cm-lp-checkbox.md-st', { timeout: 15000 });
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${OUT}/web-status-live-${tag}.png` });
    await ctx.close();

    // Sprint board cards.
    ({ ctx, page } = await session(scheme, width));
    await open(page, 'projetos-lumi-app-sprints-s2', '[data-testid=kanban-card-status]');
    await page.screenshot({ path: `${OUT}/web-status-kanban-${tag}.png` });
    await ctx.close();

    // Book settings → Tarefas.
    ({ ctx, page } = await session(scheme, width));
    await open(page, 'marca-es', '[data-testid=md-body] .md-st');
    await page.keyboard.press(' ');
    await page.waitForTimeout(150);
    await page.keyboard.type('Marcações de tarefa');
    await page.waitForTimeout(250);
    await page.keyboard.press('Enter');
    await page.waitForSelector('[data-testid=task-status-row]', { timeout: 10000 });
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}/web-status-settings-${tag}.png` });
    await ctx.close();
  }
}
await browser.close();
