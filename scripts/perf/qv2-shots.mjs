// Screenshots of the "Quadro vivo" (docs/SPEC-QUADRO-VIVO.md): the flow
// board of a projects-v2 book, the floating panel with tasks, path and
// comments, and a note board with `lumi-flow`. Needs the mock with:
//   MOCK_PM=1 MOCK_QV=1 node scripts/perf/mock-server.mjs 4797 &
//   node scripts/perf/qv2-shots.mjs http://127.0.0.1:4797 <outdir>
import { chromium } from 'playwright-core';
import { homedir } from 'node:os';
const [BASE = 'http://127.0.0.1:4797', OUT = '.'] = process.argv.slice(2);
const exe = process.env.CHROME || `${homedir()}/Library/Caches/ms-playwright/chromium_headless_shell-1181/chrome-mac/headless_shell`;
const browser = await chromium.launch({ headless: true, executablePath: exe });

async function open(page, hash) {
  // A hash change on the same document can be ignored by the shell: load it.
  await page.goto(`${BASE}/#${hash}`);
  await page.waitForTimeout(2000);
  await page.locator('button', { hasText: /^ok$/ }).first().click({ timeout: 1000 }).catch(() => {});
}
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
  await page.waitForTimeout(1500);
  await page.locator('button', { hasText: /^ok$/ }).first().click({ timeout: 1000 }).catch(() => {});
  return { ctx, page };
}
const shot = (page, name) => page.screenshot({ path: `${OUT}/qv2-${name}.png` });

for (const scheme of ['dark', 'light']) {
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    const tag = `${scheme}-${w}`;
    const { ctx, page } = await session(scheme, w, h);
    await open(page, '/b/v1/n/qv-project');
    await page.waitForSelector('[data-testid=project-view]', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(1200);
    await page.keyboard.press('2');
    await page.waitForTimeout(800);
    await page.waitForSelector('[data-testid=flow-board]', { timeout: 15000 }).catch(async () => { await shot(page, 'debug'); console.error(await page.locator('body').innerText()); process.exit(1); });
    await page.waitForTimeout(2000);
    await shot(page, `flow-board-${tag}`);
    // Walk to Reprovado (step 3, lower stack) and open the panel.
    for (const k of ['l', 'l', 'l', 'j']) { await page.keyboard.press(k); await page.waitForTimeout(120); }
    await page.keyboard.press('Tab');
    await page.waitForSelector('[data-testid=issue-comments]', { timeout: 10000 }).catch(() => console.error('no panel'));
    await page.waitForTimeout(1500);
    await shot(page, `panel-${tag}`);
    await page.locator('[data-testid=comment-thread]').first().scrollIntoViewIfNeeded().catch(() => {});
    await page.waitForTimeout(300);
    await shot(page, `panel-comments-${tag}`);
    await ctx.close();
    // The note board with a flow (a fresh session: the first route wins).
    const s2 = await session(scheme, w, h);
    await open(s2.page, '/b/v1/n/qv-board');
    await s2.page.waitForTimeout(1000);
    await shot(s2.page, `note-board-${tag}`);
    // `m` on a card in Reading: the flow-aware "mover para" picker.
    for (const k of ['l', 'l', 'l']) { await s2.page.keyboard.press(k); await s2.page.waitForTimeout(120); }
    await s2.page.keyboard.press('m');
    await s2.page.waitForTimeout(600);
    await shot(s2.page, `note-board-picker-${tag}`);
    await s2.page.keyboard.press('Escape');
    // Início with "Conversas" (fed by the mock's comment.added events).
    for (const k of [' ', 'g', 'h']) { await s2.page.keyboard.press(k); await s2.page.waitForTimeout(150); }
    await s2.page.waitForTimeout(2500);
    await shot(s2.page, `home-conversas-${tag}`);
    await s2.ctx.close();
  }
}
await browser.close();
