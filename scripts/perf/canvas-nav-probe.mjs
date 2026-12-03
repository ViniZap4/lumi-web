// Probe (regression 2026-12-03): a canvas note, then another note, via
// deep links must not throw. With Reduce Motion the canvas view unmounts
// inside Svelte's commit; Chrome's focusout on removal used to write
// structuredFocus there and the legend's keyed {#each} threw "Cannot
// read properties of undefined (reading 'e')". Runs both motion
// settings, canvas → markdown / board, with and without Edit, and checks
// the status bar legend moved to the next note's keys.
//   npm run build
//   MOCK_EXEMPLOS=1 node scripts/perf/mock-server.mjs 4881 &
//   node scripts/perf/canvas-nav-probe.mjs http://127.0.0.1:4881
// Exit 1 on any page error or a stale legend.
import { chromium } from 'playwright-core';
const [BASE = 'http://127.0.0.1:4881'] = process.argv.slice(2);
const exe = process.env.CHROME || '/Users/vinizap/Library/Caches/ms-playwright/chromium_headless_shell-1181/chrome-mac/headless_shell';
const browser = await chromium.launch({ headless: true, executablePath: exe });
const failures = [];

for (const reducedMotion of ['reduce', 'no-preference']) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 820 }, reducedMotion });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`${e.message}\n${e.stack ?? ''}`));
  await page.goto(BASE + '/');
  await page.fill('#lumi-server-url', BASE);
  await page.fill('#lumi-username', 'admin');
  await page.fill('#lumi-password', 'pw');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#lumi-username', { state: 'detached', timeout: 15000 });
  await page.waitForTimeout(800);
  for (const next of ['blocos', 'quadro', 'readme']) {
    for (const edit of [false, true]) {
      const step = `${reducedMotion}: mapa${edit ? ' (Edit)' : ''} → ${next}`;
      errors.length = 0;
      await page.goto(`${BASE}/#/b/v1/n/mapa`);
      await page.waitForSelector('[data-testid=structured-note][data-kind=canvas]', { timeout: 15000 });
      await page.click('[data-testid=structured-note]', { position: { x: 400, y: 300 } }).catch(() => {});
      if (edit) await page.keyboard.press('e');
      await page.waitForTimeout(400);
      await page.goto(`${BASE}/#/b/v1/n/${next}`);
      await page.waitForTimeout(1200);
      const legend = await page.locator('[data-testid=editor-status] [data-testid=command-legend] .items').innerText().catch(() => '');
      const stale = !legend.trim() || (/\bpan\b/.test(legend) && next !== 'quadro');
      if (errors.length || stale) failures.push(`${step}: ${errors.length ? errors.join('\n') : `stale legend: ${legend.replace(/\s+/g, ' ')}`}`);
      console.log(`${errors.length || stale ? 'FAIL' : 'ok  '} ${step}`);
    }
  }
  await ctx.close();
}
await browser.close();
if (failures.length) {
  console.error(failures.join('\n\n'));
  process.exit(1);
}
