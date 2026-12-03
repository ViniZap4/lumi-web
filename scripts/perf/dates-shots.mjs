// Screenshots of the dates work (SPEC-DATES, batch 2026-12-02): agenda,
// calendar month/week, the Kanban card detail with recurrence/reminder,
// the board calendar, the reminder toast, the Calendário settings and
// the canvas date chips. Needs the mock with MOCK_DATES=1:
//   MOCK_DATES=1 node scripts/perf/mock-server.mjs 4792 &
//   node scripts/perf/dates-shots.mjs http://127.0.0.1:4792 <outdir>
import { chromium } from 'playwright-core';
const [BASE = 'http://127.0.0.1:4792', OUT = '.'] = process.argv.slice(2);
const exe = process.env.CHROME || '/Users/vinizap/Library/Caches/ms-playwright/chromium_headless_shell-1181/chrome-mac/headless_shell';
const browser = await chromium.launch({ headless: true, executablePath: exe });

async function session(scheme, width = 1440, height = 900, reminders = false) {
  const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: scheme, reducedMotion: 'reduce', locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
  // Only the first session shows the reminder toast.
  if (!reminders) await ctx.addInitScript(() => localStorage.setItem('lumi.v2.editor', JSON.stringify({ reminders: false })));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error('[page]', e.message));
  await page.goto(BASE + '/');
  await page.fill('#lumi-server-url', BASE);
  await page.fill('#lumi-username', 'admin');
  await page.fill('#lumi-password', 'pw');
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-testid=floating-explorer]', { timeout: 15000 });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  return { ctx, page };
}

async function leader(page, keys) {
  await page.keyboard.press(' ');
  await page.waitForTimeout(150);
  await page.keyboard.type(keys);
  await page.waitForTimeout(150);
}

for (const scheme of ['dark', 'light']) {
  let { ctx, page } = await session(scheme, 1440, 900, true);
  // The reminder toast (a reminder came due 2 min ago; reminders start when idle).
  await page.waitForSelector('[data-testid=toast] .toast-actions', { timeout: 15000 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/web-reminder-toast-${scheme}.png` });
  await page.locator('[data-testid=toast] .toast-action.ghost').click().catch(() => {});

  // Agenda: Space d a.
  await leader(page, 'da');
  await page.waitForSelector('[data-testid=agenda-item]', { timeout: 10000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/web-agenda-${scheme}.png` });
  // Reschedule picker on the focused row.
  await page.keyboard.press('j');
  await page.keyboard.press('r');
  await page.waitForSelector('[data-testid=date-picker]');
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${OUT}/web-agenda-reschedule-${scheme}.png` });
  await page.keyboard.press('Escape');

  // Calendar month, then week.
  await page.getByRole('tab', { name: 'Calendário' }).click();
  await page.waitForSelector('[data-testid=calendar-item]', { timeout: 10000 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/web-calendar-month-${scheme}.png` });
  await page.locator('[data-testid=calendar-view]').focus();
  await page.keyboard.press('w');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/web-calendar-week-${scheme}.png` });
  await page.keyboard.press('Escape');
  await ctx.close();

  // Kanban: Edit, the card detail with Repetir + Lembrete, then the board calendar.
  ({ ctx, page } = await session(scheme));
  await page.goto(`${BASE}/#/b/v1/n/quadro-datas`);
  await page.waitForSelector('[data-testid=kanban-board]', { timeout: 15000 });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}/web-kanban-reading-${scheme}.png` });
  await page.keyboard.press('e');
  await page.waitForTimeout(400);
  await page.locator('.kb-card').filter({ hasText: 'Backup semanal' }).click({ position: { x: 60, y: 12 } });
  await page.waitForSelector('[data-testid=kanban-card-detail]');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/web-kanban-detail-recurrence-${scheme}.png` });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  await page.getByTestId('kanban-calendar-toggle').click();
  await page.waitForSelector('[data-testid=kanban-calendar] [data-testid=calendar-item]', { timeout: 10000 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/web-kanban-calendar-${scheme}.png` });
  await ctx.close();

  // Canvas: date chips.
  ({ ctx, page } = await session(scheme));
  await page.goto(`${BASE}/#/b/v1/n/mapa-datas`);
  await page.waitForSelector('[data-testid=canvas-date-chip]', { timeout: 15000 });
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${OUT}/web-canvas-dates-${scheme}.png` });
  await page.keyboard.press('e');
  await page.waitForTimeout(300);
  await page.getByTestId('canvas-timeline').click();
  await page.waitForTimeout(600);
  await page.getByRole('button', { name: 'Fit' }).click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/web-canvas-timeline-${scheme}.png` });
  await ctx.close();

  // Settings: book settings → Calendário, then a new subscription.
  ({ ctx, page } = await session(scheme));
  await page.keyboard.press(' ');
  await page.waitForTimeout(150);
  await page.keyboard.type('Ajustes do calendário');
  await page.waitForTimeout(200);
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-testid=calendar-settings]', { timeout: 10000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/web-settings-calendar-${scheme}.png` });
  await page.getByTestId('calendar-create').click();
  await page.waitForSelector('[data-testid=calendar-created]');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/web-settings-calendar-created-${scheme}.png` });
  await ctx.close();
}

// Phone width: the agenda as a full sheet.
const { ctx, page } = await session('dark', 390, 844);
await leader(page, 'da');
await page.waitForSelector('[data-testid=agenda-item]', { timeout: 10000 });
await page.waitForTimeout(400);
await page.screenshot({ path: `${OUT}/web-agenda-390-dark.png` });
await ctx.close();
await browser.close();
