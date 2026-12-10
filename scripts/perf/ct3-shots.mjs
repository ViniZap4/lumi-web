// Screenshots of folder styles (SPEC-CORES-TIPOS §7, CT3): the explorer
// with styled folders, the `s` picker, a styled breadcrumb and the
// "Estilo das pastas" settings section. Needs the mock with:
//   MOCK_KINDS=1 MOCK_PM=1 node scripts/perf/mock-server.mjs 4798 &
//   node scripts/perf/ct3-shots.mjs http://127.0.0.1:4798 <outdir>
import { chromium } from 'playwright-core';
import { homedir } from 'node:os';
const [BASE = 'http://127.0.0.1:4798', OUT = '.'] = process.argv.slice(2);
const exe = process.env.CHROME || `${homedir()}/Library/Caches/ms-playwright/chromium_headless_shell-1181/chrome-mac/headless_shell`;
const browser = await chromium.launch({ headless: true, executablePath: exe });
const wait = (page, ms) => page.waitForTimeout(ms);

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
  await wait(page, 1500);
  await page.locator('button', { hasText: /^ok$/ }).first().click({ timeout: 1000 }).catch(() => {});
  return { ctx, page };
}
const shot = (page, name) => page.screenshot({ path: `${OUT}/ct3-web-${name}.png` });
async function key(page, ...ks) {
  for (const k of ks) { await page.keyboard.press(k); await wait(page, 140); }
}

for (const scheme of ['dark', 'light']) {
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    const tag = `${scheme}-${w}`;
    const { ctx, page } = await session(scheme, w, h);
    await page.goto(`${BASE}/#/b/v1/n/k-sub`);
    await wait(page, 2500);
    if (w > 500) await shot(page, `breadcrumb-${tag}`);
    // The explorer at the book root: styled folder rows.
    await key(page, 'Escape');
    await page.goto(`${BASE}/#/b/v1`);
    await wait(page, 1500);
    await key(page, '-');
    await wait(page, 800);
    await key(page, '~', 'g', 'g');
    await wait(page, 500);
    await shot(page, `explorer-${tag}`);
    // Cursor on Projetos, then `s`: the picker, previewing a new tone.
    const rows = await page.locator('[data-testid=floating-explorer] .fx-current [role=option]').allInnerTexts();
    const i = rows.findIndex((r) => r.trim().startsWith('Projetos'));
    for (let n = 0; n < i; n++) await key(page, 'j');
    await key(page, 's');
    await page.waitForSelector('[data-testid=folder-style-picker]', { timeout: 8000 }).catch(() => console.error('no picker'));
    await wait(page, 400);
    await shot(page, `picker-${tag}`);
    await key(page, 'l', 'l', 'l', 'j', 'l');
    await wait(page, 300);
    await shot(page, `picker-preview-${tag}`);
    await key(page, 'Escape');
    // `s` on a note: the hint.
    await key(page, 'G', 's');
    await wait(page, 300);
    if (w > 500) await shot(page, `not-folder-${tag}`);
    await ctx.close();
  }
}
// Book settings → Pastas → Estilo das pastas (wide, dark).
const { ctx, page } = await session('dark', 1440, 900);
await page.goto(`${BASE}/#/b/v1`);
await wait(page, 1800);
await page.evaluate(() => 0);
await key(page, ' ', ' ');
await page.keyboard.type('proj');
await wait(page, 400);
await shot(page, 'palette-folders-dark-1440');
await key(page, 'Escape');
// Book settings → Pastas (the "Estilo das pastas" section at the end).
await key(page, ' ', ' ');
await page.keyboard.type('Pastas e modelos');
await wait(page, 300);
await key(page, 'Enter');
await page.waitForSelector('[data-testid=folder-styles-settings]', { timeout: 8000 }).catch(() => console.error('no section'));
await page.locator('[data-testid=folder-styles-settings]').scrollIntoViewIfNeeded().catch(() => {});
await wait(page, 500);
await shot(page, 'settings-folders-dark-1440');
await ctx.close();
await browser.close();
