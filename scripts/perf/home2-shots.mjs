// Screenshots of HOME2 (owner 2026-12-03): Início with the Livros shelf
// (focused book large, dense list), Recentes per book (`b`), the `/`
// filter, the empty book's quiet backdrop under the explorer, Esc back to
// Início, and the restyled books level (`gb`, `/`). Wide and 390 px,
// dark and light.
//   MOCK_DATES=1 MOCK_EXEMPLOS=1 MOCK_HOME=1 node scripts/perf/mock-server.mjs 4793 &
//   node scripts/perf/home2-shots.mjs http://127.0.0.1:4793 <outdir>
import { chromium } from 'playwright-core';
const [BASE = 'http://127.0.0.1:4793', OUT = '.'] = process.argv.slice(2);
const exe = process.env.CHROME || '/Users/vinizap/Library/Caches/ms-playwright/chromium_headless_shell-1181/chrome-mac/headless_shell';
const browser = await chromium.launch({ headless: true, executablePath: exe });
const shot = (page, name) => page.screenshot({ path: `${OUT}/home2-web-${name}.png` });

async function toHome(page) {
  await page.keyboard.press(' ');
  await page.waitForTimeout(150);
  await page.keyboard.type('gh');
  await page.waitForSelector('[data-testid=home-view]', { timeout: 15000 });
  await page.waitForTimeout(500);
}

for (const scheme of ['dark', 'light']) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme, reducedMotion: 'reduce', locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
  await ctx.addInitScript(() => localStorage.setItem('lumi.v2.editor', JSON.stringify({ reminders: false })));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error('[page]', e.message));
  await page.goto(BASE + '/');
  await page.fill('#lumi-server-url', BASE);
  await page.fill('#lumi-username', 'admin');
  await page.fill('#lumi-password', 'pw');
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-testid=home-view]', { timeout: 15000 });
  // Open a few notes so Recentes fills, then back with Space g h.
  for (const n of ['semana', 'quadro-datas', 'mapa-datas', 'viagem']) {
    await page.evaluate((h) => (location.hash = h), `#/b/v1/n/${n}`);
    await page.waitForSelector('[data-testid=stage]', { timeout: 15000 });
    await page.waitForTimeout(600);
  }
  await page.keyboard.press('Escape');
  await toHome(page);
  await page.waitForSelector('[data-testid=home-today-item]', { timeout: 15000 });
  await page.waitForTimeout(400);
  await shot(page, `inicio-${scheme}`);

  // Livros: gb, then j onto the second book — the big column follows.
  await page.keyboard.type('gb');
  await page.waitForTimeout(200);
  await page.evaluate(() => document.querySelector('[data-testid=home-books]')?.scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(250);
  await shot(page, `inicio-livros-${scheme}`);
  await page.keyboard.press('j');
  await page.waitForTimeout(300);
  await shot(page, `inicio-livros-j-${scheme}`);

  // Recentes narrowed to one book (f), then the / filter.
  await page.keyboard.type('gg');
  await page.keyboard.press('b');
  await page.waitForTimeout(200);
  await page.evaluate(() => document.querySelector('main')?.scrollTo(0, 0));
  await page.waitForTimeout(200);
  await shot(page, `inicio-recentes-b-${scheme}`);
  await page.keyboard.press('Escape');
  await page.keyboard.press('/');
  await page.keyboard.type('mapa');
  await page.waitForTimeout(200);
  await page.evaluate(() => document.querySelector('main')?.scrollTo(0, 0));
  await page.waitForTimeout(200);
  await shot(page, `inicio-filtro-${scheme}`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);

  // Open the first book from Livros: root navigation = the explorer over
  // a quiet backdrop; Esc closes it; Esc again → Início.
  await page.keyboard.type('gb');
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-testid=floating-explorer]', { timeout: 15000 });
  await page.waitForTimeout(500);
  await shot(page, `livro-explorador-${scheme}`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  await shot(page, `livro-fundo-${scheme}`);

  // The books level, restyled; then its / filter.
  await page.keyboard.type('gb');
  await page.waitForSelector('[data-testid=fx-books]', { timeout: 10000 });
  await page.waitForTimeout(500);
  await shot(page, `livros-gb-${scheme}`);
  await page.keyboard.press('/');
  await page.keyboard.type('pes');
  await page.waitForTimeout(300);
  await shot(page, `livros-filtro-${scheme}`);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-testid=home-view]', { timeout: 10000 });
  await page.waitForTimeout(400);
  await shot(page, `esc-volta-inicio-${scheme}`);

  // 390 px: Início (Livros) and the books sheet.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  await page.evaluate(() => document.querySelector('[data-testid=home-books]')?.scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(250);
  await shot(page, `390-inicio-livros-${scheme}`);
  await page.keyboard.type('gb');
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-testid=floating-explorer]', { timeout: 15000 });
  await page.keyboard.type('gb');
  await page.waitForSelector('[data-testid=fx-books]', { timeout: 10000 });
  await page.waitForTimeout(500);
  await shot(page, `390-livros-gb-${scheme}`);
  await ctx.close();
}
await browser.close();
