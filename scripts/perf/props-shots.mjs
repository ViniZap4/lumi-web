// Screenshots of typed properties (docs/SPEC-PROPRIEDADES.md): the issue
// panel's properties as the top line and, full screen, as the side rail,
// plus each typed editor open (date picker, tags, person, note link). Needs
// the mock with:
//   MOCK_PM=1 MOCK_QV=1 MOCK_QV2=1 MOCK_PROPS=1 node scripts/perf/mock-server.mjs 4798 &
//   node scripts/perf/props-shots.mjs http://127.0.0.1:4798 <outdir> [prefix]
import { chromium } from 'playwright-core';
import { homedir } from 'node:os';
const [BASE = 'http://127.0.0.1:4798', OUT = '.', PREFIX = 'props'] = process.argv.slice(2);
const exe = process.env.CHROME || `${homedir()}/Library/Caches/ms-playwright/chromium_headless_shell-1181/chrome-mac/headless_shell`;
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
  await page.waitForTimeout(1500);
  await page.locator('button', { hasText: /^ok$/ }).first().click({ timeout: 1000 }).catch(() => {});
  return { ctx, page };
}
const shot = (page, name) => page.screenshot({ path: `${OUT}/${PREFIX}-${name}.png` });
const key = async (page, ...keys) => {
  for (const k of keys) {
    await page.keyboard.press(k);
    await page.waitForTimeout(160);
  }
};

for (const scheme of ['dark', 'light']) {
  const { ctx, page } = await session(scheme, 1440, 900);
  await page.goto(`${BASE}/#/b/v1/n/qv-project`);
  await page.waitForTimeout(2000);
  await page.keyboard.press('2');
  await page.waitForSelector('[data-testid=flow-board]', { timeout: 15000 }).catch(() => console.error('no board'));
  await page.waitForTimeout(1200);
  await page.locator('[data-testid=flow-board] >> text=Teste do painel da issue').first().click().catch((e) => console.error('no card', e.message));
  await page.waitForTimeout(300);
  await page.keyboard.press('Tab');
  await page.waitForSelector('[data-testid=issue2-view]', { timeout: 10000 }).catch(() => console.error('no panel'));
  await page.waitForTimeout(1500);
  await shot(page, `top-${scheme}`);
  // Full screen: the side rail.
  await key(page, 'Control+w', 'z');
  await page.waitForTimeout(900);
  // Every property (the `+N` fold open).
  await page.locator('[data-testid=panel-props-more]').first().click().catch(() => {});
  await page.waitForTimeout(500);
  await shot(page, `rail-${scheme}`);
  // Each typed editor (only once the build has them).
  for (const [id, name] of [['due', 'date'], ['labels', 'tags'], ['assignee', 'person'], ['projects', 'note'], ['revisao', 'date-extra'], ['cliente', 'select']]) {
    const row = page.locator(`[data-testid=panel-props-rail] [data-prow-id="${id}"] button`).first();
    if (!(await row.count())) continue;
    await row.click();
    await page.waitForTimeout(700);
    await shot(page, `edit-${name}-${scheme}`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
  }
  await ctx.close();
}
await browser.close();
