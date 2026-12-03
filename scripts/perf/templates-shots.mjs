// Screenshots of templates, folder rules and task → note (SPEC-TEMPLATES
// §6.2): the "Nova nota a partir de modelo" picker with the rule-named
// path, the created note, "Inserir modelo" in the editor, the agenda item
// menu and its toast, the kanban card's template choice, Configurações do
// livro → Pastas and the empty-folder "Criar modelos de exemplo". Needs
// the mock with MOCK_DATES=1 (it carries the templates and the rules):
//   MOCK_DATES=1 node scripts/perf/mock-server.mjs 4793 &
//   node scripts/perf/templates-shots.mjs http://127.0.0.1:4793 <outdir>
import { chromium } from 'playwright-core';
const [BASE = 'http://127.0.0.1:4793', OUT = '.'] = process.argv.slice(2);
const exe = process.env.CHROME || '/Users/vinizap/Library/Caches/ms-playwright/chromium_headless_shell-1181/chrome-mac/headless_shell';
const browser = await chromium.launch({ headless: true, executablePath: exe });

async function session(scheme, width = 1440, height = 900) {
  const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: scheme, reducedMotion: 'reduce', locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
  await ctx.addInitScript(() => localStorage.setItem('lumi.v2.editor', JSON.stringify({ reminders: false })));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error('[page]', e.message));
  await page.goto(BASE + '/');
  await page.fill('#lumi-server-url', BASE);
  await page.fill('#lumi-username', 'admin');
  await page.fill('#lumi-password', 'pw');
  await page.keyboard.press('Enter');
  // The app launches on Início (HOME2): open the book on a note.
  await page.waitForSelector('[data-testid=home-today]', { timeout: 15000 });
  await page.goto(`${BASE}/#/b/v1/n/semana`);
  await page.waitForTimeout(1500);
  return { ctx, page };
}

async function leader(page, keys) {
  await page.keyboard.press(' ');
  await page.waitForTimeout(150);
  await page.keyboard.type(keys);
  await page.waitForTimeout(250);
}
const shot = (page, name) => page.screenshot({ path: `${OUT}/tpl-web-${name}.png` });

for (const scheme of ['dark', 'light']) {
  // 1. Nova nota a partir de modelo, in Projetos (rule: date + title).
  let { ctx, page } = await session(scheme);
  await page.goto(`${BASE}/#/b/v1/n/quadro-datas`);
  await page.waitForSelector('[data-testid=kanban-board]', { timeout: 15000 });
  await page.waitForTimeout(800);
  await leader(page, 'nt');
  await page.waitForSelector('[data-testid=template-dialog]', { timeout: 10000 });
  await page.waitForSelector('[data-testid=template-row]', { timeout: 10000 });
  await page.keyboard.type('Kickoff do app');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(300);
  await shot(page, `new-from-template-${scheme}`);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1800);
  await shot(page, `created-${scheme}`);
  await ctx.close();

  // 2. Inserir modelo at the caret (editor), then the result.
  ({ ctx, page } = await session(scheme));
  await page.goto(`${BASE}/#/b/v1/n/viagem`);
  await page.waitForTimeout(1200);
  await page.keyboard.press('e');
  await page.waitForSelector('.cm-editor', { timeout: 15000 });
  await page.waitForTimeout(800);
  await page.keyboard.press('G');
  await leader(page, 'it');
  await page.waitForSelector('[data-testid=template-row]', { timeout: 10000 });
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(300);
  await shot(page, `insert-template-${scheme}`);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(900);
  await shot(page, `inserted-${scheme}`);
  await ctx.close();

  // 3. Agenda: the item menu, then "Transformar em nota" (rule folder Reuniões).
  ({ ctx, page } = await session(scheme));
  await leader(page, 'da');
  await page.waitForSelector('[data-testid=agenda-item]', { timeout: 10000 });
  await page.waitForTimeout(400);
  await page.keyboard.press('j');
  await page.keyboard.press('m');
  await page.waitForSelector('[data-testid=item-menu]');
  await page.waitForTimeout(250);
  await shot(page, `agenda-item-menu-${scheme}`);
  await page.getByTestId('item-menu-promote').click();
  await page.waitForTimeout(1200);
  await shot(page, `agenda-promoted-${scheme}`);
  await ctx.close();

  // 4. Kanban card detail: "Promover a nota" asks for a template.
  ({ ctx, page } = await session(scheme));
  await page.goto(`${BASE}/#/b/v1/n/quadro-datas`);
  await page.waitForSelector('[data-testid=kanban-board]', { timeout: 15000 });
  await page.waitForTimeout(1000);
  await page.keyboard.press('e');
  await page.waitForTimeout(400);
  await page.locator('.kb-card').filter({ hasText: 'Escrever o changelog' }).click({ position: { x: 60, y: 12 } });
  await page.waitForSelector('[data-testid=kanban-card-detail]');
  await page.getByRole('button', { name: 'Promover a nota' }).click();
  await page.waitForSelector('[data-testid=template-dialog]', { timeout: 10000 });
  await page.waitForSelector('[data-testid=template-row]', { timeout: 10000 });
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(300);
  await shot(page, `card-promote-choose-${scheme}`);
  await ctx.close();

  // 5. Configurações do livro → Pastas; then an empty templates folder.
  ({ ctx, page } = await session(scheme));
  await leader(page, '');
  await page.keyboard.type('Pastas e modelos');
  await page.waitForTimeout(200);
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-testid=folders-settings] [data-testid=folder-rule]', { timeout: 10000 });
  await page.waitForTimeout(600);
  await shot(page, `settings-folders-${scheme}`);
  await ctx.close();
}

// Phone width: the picker.
const { ctx, page } = await session('dark', 390, 844);
await leader(page, 'nt');
await page.waitForSelector('[data-testid=template-row]', { timeout: 10000 });
await page.keyboard.type('Ideia');
await page.keyboard.press('ArrowDown');
await page.waitForTimeout(300);
await shot(page, 'new-from-template-390-dark');
await ctx.close();
await browser.close();
