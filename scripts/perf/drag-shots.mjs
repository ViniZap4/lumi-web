// Frame sequence of a kanban card drag (batch 12-03): rest, lift, in the
// air over another lane (lean), siblings making room, landing (paused
// mid-flight), landed, and a cancel flying home. Needs the mock with
// MOCK_EXEMPLOS=1:
//   MOCK_EXEMPLOS=1 node scripts/perf/mock-server.mjs 4791 &
//   node scripts/perf/drag-shots.mjs http://127.0.0.1:4791 <outdir> [prefix]
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const [BASE = 'http://127.0.0.1:4791', OUT = '.', PREFIX = 'drag-web'] = process.argv.slice(2);
const exe = process.env.CHROME || '/Users/vinizap/Library/Caches/ms-playwright/chromium-1181/chrome-mac/Chromium.app/Contents/MacOS/Chromium';
const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(exe) ? exe : undefined });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark', deviceScaleFactor: 1 });
const page = await ctx.newPage();
const wait = (ms) => page.waitForTimeout(ms);
const pause = () => page.evaluate(() => document.getAnimations().forEach((a) => a.pause()));
const play = () => page.evaluate(() => document.getAnimations().forEach((a) => a.play()));
const shot = (name) => page.screenshot({ path: `${OUT}/${PREFIX}-${name}.png`, clip: { x: 0, y: 80, width: 1440, height: 620 } });

await page.goto(BASE + '/');
await page.fill('#lumi-server-url', BASE);
await page.fill('#lumi-username', 'admin');
await page.fill('#lumi-password', 'pw');
await page.keyboard.press('Enter');
await page.waitForSelector('[data-testid=floating-explorer], [data-testid=home-view]', { timeout: 15000 });
await page.goto(`${BASE}/#/b/v1/n/quadro`);
await page.waitForSelector('.kb-card', { timeout: 15000 });
await wait(1200);
await page.keyboard.press('Escape');
await page.keyboard.press('e');
await wait(800);
// Dismiss the "livro adicionado" toast row if any.
await page.mouse.move(1400, 880);
await wait(300);
await shot('1-rest');

const card = page.locator('.kb-card').filter({ hasText: 'Desenhar a tela de login' }).first();
const a = await card.boundingBox();
const lanes = await page.locator('.kb-lane').evaluateAll((ls) => ls.map((l) => { const r = l.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }));
const x0 = a.x + 60, y0 = a.y + 14;
await page.mouse.move(x0, y0);
await page.mouse.down();
for (let i = 1; i <= 3; i++) await page.mouse.move(x0 + i * 2, y0 + i * 2);
await wait(60);
await shot('2-lift');
// Sweep fast to lane 1 (lean), screenshot mid-move.
const l1 = lanes[1];
const tx = l1.x + l1.w / 2, ty = l1.y + 60;
for (let i = 1; i <= 10; i++) {
  await page.mouse.move(x0 + ((tx - x0) * i) / 10, y0 + ((ty - y0) * i) / 10);
  await wait(8);
}
await pause();
await shot('3-in-air-lean');
await play();
await wait(300);
await shot('4-over-lane-slot');
// Into lane 2 between its two cards: siblings make room (mid-FLIP).
const l2 = lanes[2];
const c2 = await page.locator('.kb-lane').nth(2).locator('.kb-card').nth(1).boundingBox();
for (let i = 1; i <= 6; i++) {
  await page.mouse.move(tx + ((l2.x + l2.w / 2 - tx) * i) / 6, ty + ((c2.y + 4 - ty) * i) / 6);
  await wait(8);
}
await wait(70);
await pause();
await shot('5-siblings-make-room');
await play();
await wait(300);
await shot('6-slot-settled');
await page.mouse.up();
await wait(70);
await pause();
await shot('7-landing');
await play();
await wait(400);
await page.mouse.move(1400, 880);
await wait(300);
await shot('8-landed');
// Cancel: lift, carry, Esc → flies home.
const c3 = await page.locator('.kb-card').filter({ hasText: 'Tema escuro' }).first().boundingBox();
await page.mouse.move(c3.x + 50, c3.y + 12);
await page.mouse.down();
for (let i = 1; i <= 10; i++) { await page.mouse.move(c3.x + 50 + i * 40, c3.y + 12 + i * 25); await wait(8); }
await wait(250);
await page.keyboard.press('Escape');
await wait(60);
await pause();
await shot('9-cancel-flying-home');
await play();
await page.mouse.up();
await wait(400);
await shot('10-cancel-home');
await browser.close();
