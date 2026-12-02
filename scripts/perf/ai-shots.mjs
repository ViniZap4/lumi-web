// Screenshots of the AI control surface (SPEC-AI): the shared-book banner,
// the confirmation dialog, book settings → IA and Settings → IA e agentes.
// Needs the mock server with MOCK_AI=1 serving the production build:
//   MOCK_AI=1 node scripts/perf/mock-server.mjs 4782 &
//   node scripts/perf/ai-shots.mjs http://127.0.0.1:4782 <outdir>
import { chromium } from 'playwright-core';
const [BASE = 'http://127.0.0.1:4782', OUT = '.'] = process.argv.slice(2);
const exe = process.env.CHROME || '/Users/vinizap/Library/Caches/ms-playwright/chromium_headless_shell-1181/chrome-mac/headless_shell';
const browser = await chromium.launch({ headless: true, executablePath: exe });
for (const scheme of ['dark', 'light']) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: scheme });
  // This account holds agent tokens: the shell loads the AI chunk at boot.
  await ctx.addInitScript((base) => localStorage.setItem('lumi.ai.accounts.v1', JSON.stringify([`${base}#admin`])), BASE);
  const page = await ctx.newPage();
  await page.goto(BASE + '/');
  await page.fill('#lumi-server-url', BASE);
  await page.fill('#lumi-username', 'admin');
  await page.fill('#lumi-password', 'pw');
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-testid=ai-banner]', { timeout: 15000 });
  // Signing in happens after boot: wake the AI layer as a reload would.
  await page.reload();
  await page.waitForSelector('[data-testid=ai-confirm]', { timeout: 15000 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/ai-confirm-banner-${scheme}.png` });
  await page.focus('[data-testid=ai-deny]');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/ai-confirm-pill-${scheme}.png` });
  // Close the floating explorer (it opens on a book's calm home).
  if (await page.$('[data-testid=floating-explorer-scrim]')) {
    await page.click('[data-testid=floating-explorer-scrim]', { position: { x: 5, y: 790 } });
    await page.waitForTimeout(400);
  }
  await page.click('[data-testid=ai-banner] button >> nth=0');
  await page.waitForSelector('[data-testid=ai-policy-effective]', { timeout: 10000 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/ai-book-settings-${scheme}.png` });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  await page.keyboard.press(',');
  await page.waitForSelector('[data-testid=settings-view]', { timeout: 10000 });
  await page.click('[data-testid=settings-view] .sec >> nth=6');
  await page.waitForSelector('[data-testid=ai-tokens]', { timeout: 10000 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/ai-settings-${scheme}.png` });
  await ctx.close();
}
await browser.close();
