// Screenshots of the project views, part 2 (SPEC-PROJECTS §4.4–4.5):
// Roadmap, Issues (flat and grouped) and the generic table note view,
// dark/light, 1440 and 390 px. Needs the mock with MOCK_PM=1:
//   MOCK_PM=1 node scripts/perf/mock-server.mjs 4795 &
//   node scripts/perf/pm2-shots.mjs http://127.0.0.1:4795 <outdir>
import { chromium } from 'playwright-core';
const [BASE = 'http://127.0.0.1:4795', OUT = '.'] = process.argv.slice(2);
const exe = process.env.CHROME || '/Users/vinizap/Library/Caches/ms-playwright/chromium_headless_shell-1181/chrome-mac/headless_shell';
const browser = await chromium.launch({ headless: true, executablePath: exe });

async function session(scheme, width, height) {
  const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: scheme, reducedMotion: 'reduce', locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
  await ctx.addInitScript(() => localStorage.setItem('lumi.v2.editor', JSON.stringify({ reminders: false })));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error('[page]', e.message));
  await page.goto(BASE + '/');
  await page.fill('#lumi-server-url', BASE);
  await page.fill('#lumi-username', 'admin');
  await page.fill('#lumi-password', 'pw');
  await page.keyboard.press('Enter');
  // Login lands on Início: open the book (its explorer floats over it).
  await page.waitForTimeout(1500);
  await page.goto(BASE + '/#/b/v1');
  await page.waitForSelector('[data-testid=floating-explorer]', { timeout: 15000 });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  return { ctx, page };
}

async function leader(page, keys) {
  await page.keyboard.press(' ');
  await page.waitForTimeout(150);
  await page.keyboard.type(keys);
  await page.waitForTimeout(250);
}

for (const scheme of ['dark', 'light']) {
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    const tag = `${scheme}-${w}`;
    let { ctx, page } = await session(scheme, w, h);
    await leader(page, 'Pr');
    await page.waitForSelector(w > 720 ? '[data-testid=roadmap-epic]' : '.rm-list button', { timeout: 15000 });
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}/web-roadmap-${tag}.png` });

    await page.getByTestId('project-tab-issues').click();
    await page.waitForSelector(w > 720 ? '[data-testid=issue-row]' : '[data-testid=issue-card]', { timeout: 15000 });
    await page.locator('.iv-bar .ui-seg button', { hasText: 'Todas' }).click();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${OUT}/web-issues-${tag}.png` });
    await page.getByTestId('issues-group').selectOption('sprint');
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${OUT}/web-issues-grouped-${tag}.png` });
    await ctx.close();

    ({ ctx, page } = await session(scheme, w, h));
    await page.goto(`${BASE}/#/b/v1/n/tabela-de-issues`);
    await page.waitForSelector('[data-testid=table-view-row]', { timeout: 15000 });
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}/web-table-view-${tag}.png` });
    await ctx.close();
  }
}
await browser.close();
