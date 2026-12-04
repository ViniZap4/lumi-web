// Screenshots of the book chip and the book switcher (dark + light,
// desktop 1280×800 and phone 390×844). Serve dist/ with the mock first:
//   MOCK_BOOKS=1 node scripts/perf/mock-server.mjs 4781
//   node scripts/perf/books-shots.mjs <base> <outdir> <prefix>
import { chromium } from 'playwright-core';
const [BASE = 'http://127.0.0.1:4781', OUT = '.', PREFIX = 'switcher'] = process.argv.slice(2);
const exe = process.env.CHROME || '/Users/vinizap/Library/Caches/ms-playwright/chromium_headless_shell-1181/chrome-mac/headless_shell';
const browser = await chromium.launch({ headless: true, executablePath: exe });
const sizes = [['desktop', 1280, 800, false], ['phone', 390, 844, true]];
for (const [size, w, h, mobile] of sizes) {
  for (const [scheme, dark, light] of [['dark', 'tokyo-night', 'tokyo-day'], ['light', 'tokyo-night', 'catppuccin-latte']]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: scheme, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile });
    await ctx.addInitScript(([m, d, l]) => {
      localStorage.setItem('lumi.v2.theme', JSON.stringify({ mode: m, darkName: d, lightName: l }));
      localStorage.setItem('lumi.v2.bookcounts', JSON.stringify({ v1: 42, v2: 128, v3: 7, v4: 31, v5: 12 }));
    }, [scheme, dark, light]);
    const page = await ctx.newPage();
    await page.goto(BASE + '/');
    await page.fill('#lumi-server-url', BASE);
    await page.fill('#lumi-username', 'admin');
    await page.fill('#lumi-password', 'pw');
    await page.keyboard.press('Enter');
    // Launch lands on Início: open the perf book (g2 in selector order).
    await page.waitForTimeout(1500);
    if (!(await page.$('[data-testid=book-chip]'))) {
      await page.keyboard.press('g');
      await page.keyboard.press('2');
    }
    await page.waitForSelector('[data-testid=book-chip]', { timeout: 15000 });
    await page.waitForTimeout(900);
    // Close the explorer if the book opened on it: the chip alone.
    if (await page.$('[data-testid=floating-explorer]')) {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
    }
    await page.screenshot({ path: `${OUT}/${PREFIX}-${size}-chip-${scheme}.png` });
    await page.keyboard.press('g');
    await page.keyboard.press('b');
    await page.waitForSelector('[data-testid=book-switcher]');
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${OUT}/${PREFIX}-${size}-open-${scheme}.png` });
    await page.keyboard.type('rec');
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${OUT}/${PREFIX}-${size}-filter-${scheme}.png` });
    await page.keyboard.press('Escape');
    await page.keyboard.press('Tab');
    await page.keyboard.press('f');
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${OUT}/${PREFIX}-${size}-hints-${scheme}.png` });
    await ctx.close();
  }
}
await browser.close();
