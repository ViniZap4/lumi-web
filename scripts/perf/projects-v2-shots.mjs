// Screenshots of projects v2 and the calendar redesign (owner 2026-12-03):
// the project note view's tabs, a project board with issue chips, an
// issue note's properties header, the calendar (month / week / day) and
// the agenda as pane views, and the Exemplos table. Dark/light, 1440 and
// 390 px. Needs the mock with every fixture:
//   MOCK_PM=1 MOCK_DATES=1 MOCK_EXEMPLOS=1 MOCK_HOME=1 node scripts/perf/mock-server.mjs 4796 &
//   node scripts/perf/projects-v2-shots.mjs http://127.0.0.1:4796 <outdir>
import { chromium } from 'playwright-core';
const [BASE = 'http://127.0.0.1:4796', OUT = '.'] = process.argv.slice(2);
const exe = process.env.CHROME || '/Users/vinizap/Library/Caches/ms-playwright/chromium_headless_shell-1181/chrome-mac/headless_shell';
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
  await page.goto(BASE + '/#/b/v1');
  await page.waitForSelector('[data-testid=floating-explorer]', { timeout: 15000 });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  // The mock's "book added" notice.
  await page.locator('button', { hasText: /^ok$/ }).first().click({ timeout: 1000 }).catch(() => {});
  return { ctx, page };
}
async function leader(page, keys) {
  await page.keyboard.press(' ');
  await page.waitForTimeout(150);
  await page.keyboard.type(keys);
}
const shot = (page, name) => page.screenshot({ path: `${OUT}/web-${name}.png` });

for (const scheme of ['dark', 'light']) {
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    const tag = `${scheme}-${w}`;
    const { ctx, page } = await session(scheme, w, h);
    // Project note view: Projeto, Roadmap, Issues tabs.
    await leader(page, 'Pp');
    await page.waitForSelector('[data-testid=project-view]', { timeout: 15000 });
    await page.waitForTimeout(1200);
    await shot(page, `project-tabs-home-${tag}`);
    await page.keyboard.press('4');
    await page.waitForTimeout(1200);
    await shot(page, `project-tabs-roadmap-${tag}`);
    await page.keyboard.press('5');
    await page.waitForTimeout(1200);
    await shot(page, `project-tabs-issues-${tag}`);
    // Project board (sprint) with issue chips and the project bar.
    await page.goto(`${BASE}/#/b/v1/n/projetos-lumi-app-sprints-s2`);
    await page.waitForSelector('[data-testid=project-board-bar]', { timeout: 15000 });
    await page.waitForTimeout(1200);
    await shot(page, `project-board-${tag}`);
    // Issue note with its properties header.
    await page.goto(`${BASE}/#/b/v1/n/projetos-lumi-app-notas-app-6-modo-offline`);
    await page.waitForSelector('[data-testid=issue-props]', { timeout: 15000 });
    await page.waitForTimeout(1000);
    await shot(page, `issue-note-${tag}`);
    // Calendar month / week / day, then the agenda, as pane views.
    await leader(page, 'dc');
    await page.waitForSelector('[data-testid=calendar-view]', { timeout: 15000 });
    await page.keyboard.press('m');
    await page.waitForTimeout(1500);
    await shot(page, `calendar-month-${tag}`);
    await page.keyboard.press('w');
    await page.waitForTimeout(1200);
    await shot(page, `calendar-week-${tag}`);
    await page.keyboard.press('d');
    await page.waitForTimeout(1500);
    await shot(page, `calendar-day-${tag}`);
    await leader(page, 'da');
    await page.waitForSelector('[data-testid=agenda-view]', { timeout: 15000 });
    await page.waitForTimeout(1500);
    await shot(page, `agenda-pane-${tag}`);
    // Exemplos "Agenda e datas": the table whose last row wraps.
    await page.goto(`${BASE}/#/b/v1/n/agenda-datas`);
    await page.waitForTimeout(2000);
    await page.evaluate(() => [...document.querySelectorAll('table')].find((t) => /recurrence/.test(t.textContent))?.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(500);
    await shot(page, `table-reading-${tag}`);
    await ctx.close();
  }
}
// Split: a sprint board beside the roadmap (Space P o r), then the calendar in the right pane.
{
  const { ctx, page } = await session('dark', 1440, 900);
  await page.goto(`${BASE}/#/b/v1/n/projetos-lumi-app-sprints-s2`);
  await page.waitForTimeout(2500);
  await leader(page, 'Por');
  await page.waitForTimeout(2500);
  await shot(page, 'split-board-roadmap-dark-1440');
  await leader(page, 'dc');
  await page.waitForTimeout(2000);
  await shot(page, 'split-board-calendar-dark-1440');
  await ctx.close();
}
// v2b: the issue panel on a project card, dd's inline confirm, the
// calendar with every book (needs MOCK_HOME=1 for the second book).
{
  const { ctx, page } = await session('dark', 1440, 900);
  await page.goto(`${BASE}/#/b/v1/n/projetos-lumi-app-sprints-s2`);
  await page.waitForSelector('[data-testid=project-board-bar]', { timeout: 15000 });
  await page.waitForTimeout(1000);
  await page.locator('.kb-card', { hasText: 'APP-3' }).first().click();
  await page.waitForSelector('[data-testid=issue-card-detail]', { timeout: 10000 });
  await page.waitForTimeout(1000);
  await shot(page, 'issue-panel-dark-1440');
  await leader(page, 'Pi');
  await page.waitForSelector('[data-testid=issue-row]', { timeout: 15000 });
  await page.keyboard.press('j');
  await page.keyboard.press('d');
  await page.keyboard.press('d');
  await page.waitForTimeout(400);
  await shot(page, 'project-dd-confirm-dark-1440');
  await page.keyboard.press('n');
  await leader(page, 'dc');
  await page.waitForSelector('[data-testid=calendar-view]', { timeout: 15000 });
  await page.keyboard.press('b');
  await page.keyboard.press('/');
  await page.waitForTimeout(2500);
  await shot(page, 'calendar-all-books-dark-1440');
  await page.keyboard.press('Escape');
  await page.keyboard.press('d');
  await page.waitForTimeout(1500);
  await shot(page, 'calendar-day-resize-dark-1440');
  await ctx.close();
}
await browser.close();
