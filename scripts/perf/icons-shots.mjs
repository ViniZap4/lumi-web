// Screenshots of the dates line-icon set and the site icons before
// external links (batch 2026-12-03): Início Hoje, agenda, calendar,
// Kanban card chips + detail, canvas chips + link node, and a note with
// external links in Reading and Live. Needs the mock with MOCK_DATES=1
// (it serves /api/favicons/:host for a few hosts, 404 for the rest):
//   MOCK_DATES=1 MOCK_EXEMPLOS=1 node scripts/perf/mock-server.mjs 4794 &
//   node scripts/perf/icons-shots.mjs http://127.0.0.1:4794 <outdir> [prefix]
import { chromium } from 'playwright-core';
const [BASE = 'http://127.0.0.1:4794', OUT = '.', PREFIX = 'web'] = process.argv.slice(2);
const exe = process.env.CHROME || '/Users/vinizap/Library/Caches/ms-playwright/chromium_headless_shell-1181/chrome-mac/headless_shell';
const browser = await chromium.launch({ headless: true, executablePath: exe });
const shot = (page, name, scheme, clip) => page.screenshot({ path: `${OUT}/${PREFIX}-${name}-${scheme}.png`, ...(clip ? { clip } : {}) });
const third = (url) => !url.startsWith(BASE) && !url.startsWith('data:') && !url.startsWith('blob:');

for (const scheme of ['dark', 'light']) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 820 }, colorScheme: scheme, reducedMotion: 'reduce', locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
  await ctx.addInitScript(() => localStorage.setItem('lumi.v2.editor', JSON.stringify({ reminders: false })));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error('[page]', e.message));
  page.on('request', (r) => { if (third(r.url())) console.error('[third-party request]', r.url()); });
  await page.goto(BASE + '/');
  await page.fill('#lumi-server-url', BASE);
  await page.fill('#lumi-username', 'admin');
  await page.fill('#lumi-password', 'pw');
  await page.keyboard.press('Enter');
  const open = async (id, sel, wait = 1200) => {
    await page.evaluate((h) => (location.hash = h), `#/b/v1/n/${id}`);
    await page.waitForSelector(sel, { timeout: 15000 });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(wait);
  };
  await page.waitForSelector('[data-testid=home-today-item]', { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(700);
  await shot(page, 'home-hoje', scheme);
  await open('semana', '[data-testid=stage]', 600);
  await page.keyboard.press(' ');
  await page.waitForTimeout(150);
  await page.keyboard.type('da');
  await page.waitForSelector('[data-testid=agenda-item]', { timeout: 10000 });
  await page.waitForTimeout(500);
  await shot(page, 'agenda', scheme);
  await page.getByRole('tab', { name: 'Calendário' }).click();
  await page.waitForSelector('[data-testid=calendar-item]', { timeout: 10000 });
  await page.waitForTimeout(400);
  await shot(page, 'calendar', scheme);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');


  await open('links', '.md-body a[href^="https://github.com"]');
  await shot(page, 'links-reading', scheme);
  await page.keyboard.press('e');
  await page.waitForSelector('.cm-lp-fav', { timeout: 10000 }).catch(() => console.error('no .cm-lp-fav in Live'));
  await page.waitForTimeout(800);
  await page.mouse.click(5, 5);
  await shot(page, 'links-live', scheme);

  await open('quadro-datas', '[data-testid=kanban-board]');
  await shot(page, 'kanban', scheme);
  await page.keyboard.press('e');
  await page.waitForTimeout(400);
  await page.locator('.kb-card').filter({ hasText: 'Backup semanal' }).click({ position: { x: 60, y: 12 } });
  await page.waitForSelector('[data-testid=kanban-card-detail]');
  await page.waitForTimeout(400);
  await shot(page, 'kanban-detail', scheme);
  await page.keyboard.press('Escape');

  await open('mapa-datas', '[data-testid=canvas-date-chip]', 1200);
  await shot(page, 'canvas', scheme);

  await ctx.close();
}
await browser.close();
