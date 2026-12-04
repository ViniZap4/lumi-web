// Screenshots of the app in English (i18n): Início, a note, the
// explorer, the book switcher and Settings. Serve dist/ with the mock:
//   MOCK_BOOKS=1 node scripts/perf/mock-server.mjs 4781
//   node scripts/perf/i18n-shots.mjs <base> <outdir> [browser locale, en-US]
//   (pt-BR run: GENERAL=Geral node scripts/perf/i18n-shots.mjs <base> <outdir> pt-BR)
import { chromium } from 'playwright-core';
const [BASE = 'http://127.0.0.1:4781', OUT = '.', LANG = 'en-US'] = process.argv.slice(2);
const exe = process.env.CHROME || '/Users/vinizap/Library/Caches/ms-playwright/chromium_headless_shell-1181/chrome-mac/headless_shell';
const browser = await chromium.launch({ headless: true, executablePath: exe });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'dark', locale: LANG });
await ctx.addInitScript(() => {
  localStorage.setItem('lumi.v2.bookcounts', JSON.stringify({ v1: 42, v2: 128, v3: 7, v4: 31, v5: 12 }));
});
const page = await ctx.newPage();
const shot = async (name) => {
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  console.log('shot', name);
};
await page.goto(BASE + '/');
await page.waitForSelector('#lumi-server-url');
await shot('0-login');
await page.fill('#lumi-server-url', BASE);
await page.fill('#lumi-username', 'admin');
await page.fill('#lumi-password', 'pw');
await page.keyboard.press('Enter');
await page.waitForTimeout(2000);
await shot('1-home');
// Settings, opened from Início (`,`), then the General section.
await page.keyboard.press(',');
await page.waitForSelector('[data-testid=settings-view]', { timeout: 8000 });
await shot('5-settings');
await page.locator('[data-testid=settings-view] .nav button', { hasText: process.env.GENERAL || 'General' }).first().click();
await shot('6-settings-general');
await page.keyboard.press('Escape');
await page.keyboard.press('Escape');
await page.waitForTimeout(400);
await page.keyboard.press('g');
await page.keyboard.press('2');
await page.waitForSelector('[data-testid=book-chip]', { timeout: 15000 });
await page.waitForTimeout(900);
if (!(await page.$('[data-testid=floating-explorer]'))) {
  await page.keyboard.press('-');
  await page.waitForTimeout(600);
}
await shot('2-explorer');
// Into the first folder, then open its first note.
await page.keyboard.press('Enter');
await page.waitForTimeout(500);
await page.keyboard.press('Enter');
await page.waitForTimeout(1500);
await shot('3-note');
await page.keyboard.press('Escape');
await page.keyboard.press('g');
await page.keyboard.press('b');
await page.waitForSelector('[data-testid=book-switcher]', { timeout: 5000 }).catch(() => {});
await shot('4-book-switcher');
await browser.close();
