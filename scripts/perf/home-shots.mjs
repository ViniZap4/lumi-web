// Screenshots of Início (HOME.md, owner 2026-12-03): wide and 390 px,
// dark and light, plus the Geral settings. Needs the mock with dates and
// a second book:
//   MOCK_DATES=1 MOCK_EXEMPLOS=1 MOCK_HOME=1 node scripts/perf/mock-server.mjs 4793 &
//   node scripts/perf/home-shots.mjs http://127.0.0.1:4793 <outdir>
import { chromium } from 'playwright-core';
const [BASE = 'http://127.0.0.1:4793', OUT = '.'] = process.argv.slice(2);
const exe = process.env.CHROME || '/Users/vinizap/Library/Caches/ms-playwright/chromium_headless_shell-1181/chrome-mac/headless_shell';
const browser = await chromium.launch({ headless: true, executablePath: exe });

for (const scheme of ['dark', 'light']) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme, reducedMotion: 'reduce', locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
  await ctx.addInitScript(() => localStorage.setItem('lumi.v2.editor', JSON.stringify({ reminders: false })));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error('[page]', e.message));
  await page.goto(BASE + '/');
  await page.fill('#lumi-server-url', BASE);
  await page.fill('#lumi-username', 'admin');
  await page.fill('#lumi-password', 'pw');
  await page.keyboard.press('Enter');
  // The launch view is Início.
  await page.waitForSelector('[data-testid=home-view]', { timeout: 15000 });
  // Open a few notes so Recentes fills, then come back with Space g h.
  for (const n of ['semana', 'quadro-datas', 'mapa-datas', 'viagem']) {
    await page.evaluate((h) => (location.hash = h), `#/b/v1/n/${n}`);
    await page.waitForSelector('[data-testid=stage]', { timeout: 15000 });
    await page.waitForTimeout(700);
  }
  await page.keyboard.press('Escape');
  await page.keyboard.press(' ');
  await page.waitForTimeout(150);
  await page.keyboard.type('gh');
  await page.waitForSelector('[data-testid=home-today-item]', { timeout: 15000 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/home-web-wide-${scheme}.png` });
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${OUT}/home-web-wide-books-cursor-${scheme}.png` });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  await page.evaluate(() => document.querySelector('main')?.scrollTo(0, 0));
  await page.screenshot({ path: `${OUT}/home-web-390-${scheme}.png` });
  await page.screenshot({ path: `${OUT}/home-web-390-full-${scheme}.png`, fullPage: false });
  await page.evaluate(() => { const m = document.querySelector('main'); if (m) m.scrollTop = m.scrollHeight; });
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${OUT}/home-web-390-books-${scheme}.png` });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.keyboard.press(',');
  await page.waitForSelector('[data-testid=on-launch]', { timeout: 10000 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/home-web-settings-geral-${scheme}.png` });
  await ctx.close();
}
await browser.close();
