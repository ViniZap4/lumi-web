// Screenshots of the project sheet (SPEC-PROJECTS §4, batch 2026-12-03).
// Needs the mock with MOCK_PM=1 and a fresh build:
//   MOCK_PM=1 node scripts/perf/mock-server.mjs 4793 &
//   node scripts/perf/pm-shots.mjs http://127.0.0.1:4793 <outdir> [view,view,…]
// Views: project, backlog-plan, sprint, reports, create-issue (default:
// all of them); roadmap and issues are wired too (tab + view id) for the
// lead to add. Each view is shot dark/light at 1440 and 390 px wide:
// <outdir>/web-<view>-<scheme>-<width>.png.
import { chromium } from 'playwright-core';
const [BASE = 'http://127.0.0.1:4793', OUT = '.', LIST] = process.argv.slice(2);
const exe = process.env.CHROME || '/Users/vinizap/Library/Caches/ms-playwright/chromium_headless_shell-1181/chrome-mac/headless_shell';
const browser = await chromium.launch({ headless: true, executablePath: exe });

/** view id → how to reach it once the sheet is open (key on the sheet root + extra steps). */
const VIEWS = {
  project: { leader: 'Pp', ready: '[data-testid=project-home] h2' },
  'backlog-plan': { leader: 'Pl', ready: '[data-testid=backlog-card]', after: async (page) => {
    const cards = page.locator('[data-testid=backlog-card]');
    await cards.nth(0).click();
    await cards.nth(3).click();
    await page.waitForTimeout(300);
  } },
  sprint: { leader: 'Ps', ready: '[data-testid=chart-burndown] svg' },
  reports: { leader: 'Pg', ready: '[data-testid=chart-velocity] svg' },
  'create-issue': { leader: 'ni', ready: '[data-testid=create-issue] input[name=title]', after: async (page) => {
    await page.fill('[data-testid=create-issue] input[name=title]', 'Exportar para PDF');
    await page.fill('[data-testid=create-issue] input[name=est]', '3');
  } },
  roadmap: { leader: 'Pr', ready: '[data-testid=project-view-RoadmapView], [data-testid=project-roadmap]' },
  issues: { leader: 'Pi', ready: '[data-testid=project-view-IssuesView], [data-testid=project-issues]' },
};
const want = (LIST ? LIST.split(',') : ['project', 'backlog-plan', 'sprint', 'reports', 'create-issue']).filter((v) => VIEWS[v]);

async function session(scheme, width) {
  const ctx = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, colorScheme: scheme, reducedMotion: 'reduce', locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
  await ctx.addInitScript(() => localStorage.setItem('lumi.v2.editor', JSON.stringify({ reminders: false })));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error('[page]', e.message));
  await page.goto(BASE + '/');
  await page.fill('#lumi-server-url', BASE);
  await page.fill('#lumi-username', 'admin');
  await page.fill('#lumi-password', 'pw');
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-testid=home-view]', { timeout: 15000 });
  // Open the project's own note (the sheet picks the project of the open note).
  await page.evaluate(() => (location.hash = '#/b/v1/n/projetos-lumi-app-project'));
  await page.waitForSelector('[data-testid=stage]', { timeout: 15000 });
  await page.waitForTimeout(500);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  return { ctx, page };
}

async function leader(page, keys) {
  await page.keyboard.press(' ');
  await page.waitForTimeout(200);
  await page.keyboard.type(keys);
  await page.waitForTimeout(250);
}

for (const scheme of ['dark', 'light']) {
  for (const width of [1440, 390]) {
    for (const v of want) {
      const { ctx, page } = await session(scheme, width);
      try {
        await leader(page, VIEWS[v].leader);
        await page.waitForSelector(VIEWS[v].ready, { timeout: 10000 });
        await page.waitForTimeout(500);
        if (VIEWS[v].after) await VIEWS[v].after(page);
        await page.waitForTimeout(300);
        await page.screenshot({ path: `${OUT}/web-${v}-${scheme}-${width}.png` });
        console.log('shot', v, scheme, width);
      } catch (e) {
        console.error('FAILED', v, scheme, width, e.message);
        await page.screenshot({ path: `${OUT}/web-${v}-${scheme}-${width}-FAILED.png` }).catch(() => {});
      }
      await ctx.close();
    }
  }
}
await browser.close();
