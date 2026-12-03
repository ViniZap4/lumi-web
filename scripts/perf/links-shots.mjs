// Screenshots of the links helpers (links contract 2026-12-02): an
// ambiguous wikilink in the reader + its hover card, the converter's
// preview (note scope, planned on the live session) and Settings →
// "Formato dos links". Needs the mock with the Exemplos notes plus a demo
// note holding an ambiguous [[plano]]:
//   MOCK_EXEMPLOS=1 MOCK_EXTRA_NOTES=<links-notes.json> node scripts/perf/mock-server.mjs 4791 &
//   node scripts/perf/links-shots.mjs http://127.0.0.1:4791 <outdir>
import { chromium } from 'playwright-core';
const [BASE = 'http://127.0.0.1:4791', OUT = '.'] = process.argv.slice(2);
const exe = process.env.CHROME || '/Users/vinizap/Library/Caches/ms-playwright/chromium_headless_shell-1181/chrome-mac/headless_shell';
const browser = await chromium.launch({ headless: true, executablePath: exe });

async function open(scheme, note) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 820 }, colorScheme: scheme, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await page.goto(BASE + '/');
  await page.fill('#lumi-server-url', BASE);
  await page.fill('#lumi-username', 'admin');
  await page.fill('#lumi-password', 'pw');
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-testid=floating-explorer]', { timeout: 15000 });
  await page.goto(`${BASE}/#/b/v1/n/${note}`);
  await page.waitForSelector('.md-body a.md-wikilink', { timeout: 15000 });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(600);
  return { ctx, page };
}

async function palette(page, text) {
  await page.keyboard.press('Meta+k');
  await page.waitForSelector('[data-testid=command-palette] input, .palette input', { timeout: 5000 });
  await page.keyboard.type(text);
  await page.waitForTimeout(250);
  await page.keyboard.press('Enter');
}

for (const scheme of ['dark', 'light']) {
  const { ctx, page } = await open(scheme, 'links-demo');
  // Reader: the ambiguous link's dotted underline, then its hover card.
  const amb = page.locator('a.md-link-ambiguous').first();
  await amb.waitFor({ timeout: 5000 });
  await page.screenshot({ path: `${OUT}/web-links-ambiguous-${scheme}.png` });
  await amb.hover();
  await page.waitForSelector('[data-testid=hover-ambiguous]', { timeout: 5000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/web-links-ambiguous-hover-${scheme}.png` });
  // The live editor shows the same underline.
  await page.mouse.move(1200, 780);
  await page.waitForTimeout(700);
  // Edit (live session), then the converter's preview.
  await palette(page, 'Edit note');
  await page.waitForSelector('.cm-editor', { timeout: 10000 });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}/web-links-live-ambiguous-${scheme}.png` });
  // The palette's "Converter wikilinks em links markdown (nota)" = `:links convert`.
  await page.locator('.cm-content').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Escape');
  await page.keyboard.type(':links convert');
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-testid=links-dialog]', { timeout: 10000 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/web-links-convert-preview-${scheme}.png` });
  await page.click('[data-testid=links-confirm]');
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUT}/web-links-converted-${scheme}.png` });
  await ctx.close();
}
await browser.close();
