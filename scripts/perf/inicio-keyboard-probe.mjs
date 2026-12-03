// Keyboard-only audit of Início (owner 2026-12-03: "ainda não está muito
// bom com vim motion e controle só com o keyboard"). Signs in, lands on
// Início and drives every action with keys alone, printing one line per
// check: PASS/FAIL, what was pressed and what the page showed.
//   MOCK_HOME=1 MOCK_DATES=1 MOCK_EXEMPLOS=1 MOCK_PM=1 node scripts/perf/mock-server.mjs 4811 &
//   node scripts/perf/inicio-keyboard-probe.mjs http://127.0.0.1:4811   (REDUCE=1: Reduce Motion)
import { chromium } from 'playwright-core';
const [BASE = 'http://127.0.0.1:4811'] = process.argv.slice(2);
const exe = process.env.CHROME || '/Users/vinizap/Library/Caches/ms-playwright/chromium_headless_shell-1181/chrome-mac/headless_shell';
const browser = await chromium.launch({ headless: true, executablePath: exe });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 760 }, reducedMotion: process.env.REDUCE ? 'reduce' : 'no-preference', locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
await ctx.addInitScript(() => localStorage.setItem('lumi.v2.editor', JSON.stringify({ reminders: false })));
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

let fails = 0;
function check(name, ok, info = '') {
  if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? `  — ${info}` : ''}`);
}
const wait = (ms) => page.waitForTimeout(ms);
const press = async (...keys) => {
  for (const k of keys) {
    await page.keyboard.press(k);
    await wait(60);
  }
};

/** Where focus is and where the cursor row is. */
const state = () =>
  page.evaluate(() => {
    const a = document.activeElement;
    const cur = document.querySelector('[data-testid=home-view] .cursor [data-nav], [data-testid=home-view] [data-nav].cursor');
    const main = document.querySelector('[data-testid=home-view] main');
    const inView = (el) => {
      if (!el || !main) return false;
      const r = el.getBoundingClientRect();
      const m = main.getBoundingClientRect();
      return r.top >= m.top - 1 && r.bottom <= m.bottom + 1;
    };
    const sec = (el) => el?.closest('[data-testid=home-today]') ? 'hoje' : el?.closest('[data-testid=home-recents]') ? 'recentes' : el?.closest('[data-testid=home-books]') ? 'livros' : el?.closest('.quick') ? 'acoes' : null;
    return {
      active: a === document.body ? 'body' : `${a?.tagName?.toLowerCase()}${a?.dataset?.testid ? '#' + a.dataset.testid : ''}${a?.dataset?.nav != null ? '@' + a.dataset.nav : ''}`,
      activeSec: sec(a),
      cursor: cur ? Number(cur.getAttribute('data-nav')) : null,
      cursorSec: sec(cur),
      cursorText: cur?.textContent?.trim().slice(0, 40) ?? null,
      cursorInView: inView(cur),
      ring: cur ? getComputedStyle(cur.closest('li') ?? cur).boxShadow + ' / bg ' + getComputedStyle(cur.closest('li') ?? cur).backgroundColor : null,
      legend: document.querySelector('[data-testid=command-legend]')?.textContent?.replace(/\s+/g, ' ').trim() ?? null,
    };
  });
const has = (sel) => page.evaluate((s) => !!document.querySelector(s), sel);

// ---- sign in, fill Recentes, land on Início ----------------------------------------------
await page.goto(BASE + '/');
await page.fill('#lumi-server-url', BASE);
await page.fill('#lumi-username', 'admin');
await page.fill('#lumi-password', 'pw');
await page.keyboard.press('Enter');
await page.waitForSelector('[data-testid=home-view]', { timeout: 15000 });
const s0 = await state();
check('focus on first paint (no key pressed)', s0.active !== 'body', `active=${s0.active} cursor=${s0.cursor}`);
for (const n of ['semana', 'quadro-datas', 'mapa-datas', 'viagem']) {
  await page.evaluate((h) => (location.hash = h), `#/b/v1/n/${n}`);
  await page.waitForSelector('[data-testid=stage]', { timeout: 15000 });
  await wait(500);
}
await page.keyboard.press('Escape');
await page.keyboard.press(' ');
await wait(150);
await page.keyboard.type('gh');
await page.waitForSelector('[data-testid=home-view]', { timeout: 15000 });
await wait(80);
const sEarly = await state();
await page.waitForSelector('[data-testid=home-today-item]', { timeout: 15000 });
await wait(600);
const s1 = await state();
check('visible cursor on load (Space g h, no key pressed)', s1.cursor != null && s1.active !== 'body', `early=${sEarly.active} now active=${s1.active} cursor=${s1.cursor}@${s1.cursorSec} ring=${s1.ring}`);
check('cursor starts in Hoje', s1.cursorSec === 'hoje', `${s1.cursorSec}`);
check('legend shows Início keys', /INÍCIO/.test(s1.legend ?? ''), s1.legend ?? '');

// ---- motions -----------------------------------------------------------------------------
const c0n = s1.cursor ?? 0;
await press('j');
let s = await state();
check('j moves down', s.cursor === c0n + 1 && s.active.endsWith('@' + s.cursor), `cursor=${s.cursor} active=${s.active}`);
await press('k');
s = await state();
check('k moves up', s.cursor === c0n);
await press('3', 'j');
s = await state();
check('3j moves three', s.cursor === c0n + 3, `cursor=${s.cursor} ${s.cursorSec}`);
await press('G');
s = await state();
check('G to the last row, scrolled into view', (s.cursorSec === 'acoes' || s.cursorSec === 'livros') && s.cursorInView, `cursor=${s.cursor} ${s.cursorSec} inView=${s.cursorInView}`);
await press('g', 'g');
s = await state();
check('gg back to the top, in view', s.cursor === 0 && s.cursorInView, `cursor=${s.cursor} inView=${s.cursorInView}`);
await press('Control+d');
s = await state();
check('Ctrl-d half page', (s.cursor ?? 0) > 0 && s.cursorInView, `cursor=${s.cursor} inView=${s.cursorInView}`);
await press('Control+u');
s = await state();
check('Ctrl-u half page', s.cursor === 0);

// ---- sections ----------------------------------------------------------------------------
await press('Tab');
s = await state();
check('Tab → Recentes', s.cursorSec === 'recentes', `${s.cursorSec} active=${s.active}`);
await press('Tab');
s = await state();
check('Tab → Livros', s.cursorSec === 'livros', `${s.cursorSec}`);
await press('Tab');
s = await state();
check('Tab after Livros → Ações', s.cursorSec === 'acoes', `${s.cursorSec} active=${s.active}`);
await press('4', 'j');
s = await state();
check('4j in Ações reaches Paleta', /Paleta/.test(s.cursorText ?? ''), s.cursorText ?? '');
await press('l');
await wait(300);
check('l on an action runs it (Paleta opens)', await has('[data-testid=palette]'));
await press('Escape');
await wait(250);
s = await state();
check('focus back on the action after the palette', s.active.includes('home-action'), s.active);
await press('Shift+Tab');
s = await state();
check('Shift-Tab goes back', s.cursorSec === 'livros', `${s.cursorSec}`);
// Quick actions (Nova nota, Agenda, …): reachable as a section?
let reachedActions = false;
for (let i = 0; i < 5; i++) {
  await press('Tab');
  s = await state();
  if (s.cursorSec === 'acoes' || s.activeSec === 'acoes') reachedActions = true;
}
check('quick actions reachable by Tab / section keys', reachedActions);
await press('g', 'g');

// ---- `b`, `/`, n N, Esc ------------------------------------------------------------------
const chip = () => page.evaluate(() => document.querySelector('[data-testid=home-recents-filter]')?.textContent?.trim() ?? null);
const c0 = await chip();
await press('b');
const c1 = await chip();
check('b narrows Recentes to a book', c0 !== c1, `${c0} → ${c1}`);
await press('Escape');
check('Esc clears the Recentes book', (await chip()) === c0, `${await chip()}`);
await press('/');
s = await state();
check('/ focuses the filter', /input/.test(s.active), s.active);
await page.keyboard.type('pão');
await press('Enter');
s = await state();
check('Enter in the filter returns focus to the cursor row', s.active.includes('@') && s.cursor != null, `active=${s.active} cursor=${s.cursorText}`);
await press('n');
s = await state();
check('n walks the matches', s.cursor != null, `${s.cursorText}`);
await press('Escape');
s = await state();
check('Esc clears the filter, focus stays on a row', !(await has('[data-testid=home-filter]')) && s.active !== 'body', `active=${s.active}`);

// ---- x / toast / focus -------------------------------------------------------------------
await press('g', 'g');
const title0 = (await state()).cursorText;
await press('x');
await wait(400);
const toast = await page.evaluate(() => [...document.querySelectorAll('[data-testid=toast]')].map((t) => t.textContent.trim()).join(' | '));
s = await state();
check('x concludes the Hoje item (toast or the row leaves Hoje)', /Conclu/.test(toast) || s.cursorText !== title0, `${title0} → ${s.cursorText} toast "${toast}"`);
check('focus survives the toast', s.active !== 'body', `active=${s.active}`);
// Undo the toggle by key? (the toast's Desfazer)
await wait(200);
await press('f');
await wait(150);
const toastHint = await page.evaluate(() => {
  const b = document.querySelector('[data-testid=toast-action]');
  if (!b) return null;
  const r = b.getBoundingClientRect();
  return [...document.querySelectorAll('[data-testid=hint-overlay] *')].some((h) => { const q = h.getBoundingClientRect(); return Math.abs(q.left - Math.max(2, r.left)) < 4 && h.textContent.trim().length > 0; });
});
check('toast Desfazer reachable by key (f labels it)', toastHint !== false, toastHint == null ? 'n/a: no undo toast from this mock book' : `toastHint=${toastHint}`);
await press('Escape');
await wait(800);

// ---- f hint mode, item menu, gS ----------------------------------------------------------
await press('f');
await wait(150);
const hints = await page.evaluate(() => document.querySelectorAll('[data-testid=hint-overlay] .hint, [data-testid=hint-overlay] span').length);
check('f opens hint mode on Início', await has('[data-testid=hint-overlay]'), `labels=${hints}`);
await press('Escape');
await press('g', 'g');
await press('g', 'g');
for (const k of ['m', 'Shift+F10', 'ContextMenu']) {
  await press(k);
  await wait(250);
  const open = await has('[data-testid=item-menu]');
  check(`${k} opens the Hoje item menu`, open);
  if (open) {
    s = await state();
    check(`  …menu has focus (${k})`, /menuitem|button/.test(s.active), s.active);
    await press('Escape');
    await wait(150);
    s = await state();
    check(`  …Esc returns focus to the row (${k})`, s.active.includes('@'), s.active);
  }
}
await press('m');
await wait(250);
const items = await page.evaluate(() => [...document.querySelectorAll('[data-testid=item-menu] [role=menuitem]')].map((b) => b.textContent.trim()));
check('Hoje menu lists open / split / reschedule / status / promote', items.some((t) => /amanhã/.test(t)) && items.some((t) => /status/i.test(t)) && items.some((t) => /Transformar/.test(t)), items.join(' | '));
await press('Escape');
await wait(150);
await press('g', 'S');
await wait(300);
check('gS opens the status picker on a Hoje task', await has('[data-testid=status-picker]'));
await press('Escape');
await wait(150);
s = await state();
check('focus back on the row after the status picker', s.active.includes('@'), s.active);

// ---- leader, palette, help ---------------------------------------------------------------
await press(' ');
await wait(250);
check('Space opens the palette', await has('[data-testid=palette]'));
await press('Escape');
await wait(250);
s = await state();
check('focus back on the cursor row after the palette', s.active.includes('@'), s.active);
await press('?');
await wait(300);
const helpTop = await page.evaluate(() => document.querySelector('[data-testid=help] h3, [data-testid=help] h2:not(#help-title)')?.textContent?.trim());
check('? lists Início keys first', /In[ií]cio/.test(helpTop ?? ''), `first section: ${helpTop}`);
await press('Escape');
await wait(250);
s = await state();
check('focus back after help', s.active.includes('@'), s.active);

// ---- stray letters -----------------------------------------------------------------------
const hashBefore = await page.evaluate(() => location.hash);
// Unbound on Início (e/i open, q/Esc leave, [ ] switch books: all bound).
for (const k of 'wtyuaspzcvHLM{}'.split('')) await page.keyboard.press(k);
await wait(200);
s = await state();
check('stray letters leave Início and focus intact', (await has('[data-testid=home-view]')) && s.active !== 'body' && hashBefore === (await page.evaluate(() => location.hash)), `active=${s.active}`);

// ---- Enter into a book and back: cursor persists -----------------------------------------
// A markdown recent (`semana`), found with / and opened with ⏎.
await press('/');
await page.keyboard.type('semana');
await press('Enter');
s = await state();
const was = s.cursorText;
await press('Enter');
await page.waitForSelector('[data-testid=stage]', { timeout: 15000 });
await wait(500);
if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '/in-book.png' });
await page.keyboard.press('Escape');
await wait(200);
if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '/in-book-esc.png' });
await page.keyboard.press(' ');
await wait(150);
await page.keyboard.type('gh');
await page.waitForSelector('[data-testid=home-view]', { timeout: 15000 });
await page.waitForSelector('[data-testid=home-today-item]', { timeout: 15000 });
await wait(600);
s = await state();
check('cursor position persists after Space g h', s.cursorSec === 'recentes' && s.cursorText === was, `was "${was}" now ${s.cursorSec} "${s.cursorText}" active=${s.active}`);

// ---- books level from Início (gb → Enter → explorer; gb there) ---------------------------
await press('g', 'b');
await wait(400);
s = await state();
check('gb jumps to Livros', s.cursorSec === 'livros' && s.cursorInView, `${s.cursorSec}`);
await press('Enter');
await page.waitForSelector('[data-testid=floating-explorer]', { timeout: 15000 });
await wait(300);
await press('g', 'b');
await page.waitForSelector('[data-testid=fx-books]', { timeout: 10000 });
await wait(300);
const bk = await page.evaluate(() => {
  const a = document.activeElement;
  const cur = document.querySelector('[data-testid=fx-books] [aria-selected="true"], [data-testid=fx-books] .cursor, [data-testid=fx-books] [aria-current="true"]');
  return { active: a === document.body ? 'body' : a?.tagName + (a?.dataset?.testid ? '#' + a.dataset.testid : ''), cursor: cur?.textContent?.trim().slice(0, 30) ?? null };
});
check('books level has a visible cursor and focus', bk.cursor != null && bk.active !== 'body', JSON.stringify(bk));
const bkState = () => page.evaluate(() => {
  const a = document.activeElement;
  const cur = document.querySelector('[data-testid=fx-books] [aria-selected="true"], [data-testid=fx-books] [aria-current="true"]');
  const r = cur?.getBoundingClientRect();
  return { cur: cur?.textContent?.trim().slice(0, 24) ?? null, inView: !!r && r.top >= 0 && r.bottom <= innerHeight, active: a === document.body ? 'body' : a?.tagName };
});
await press('G');
let b1 = await bkState();
await press('g', 'g');
let b2 = await bkState();
check('books level: G / gg move a visible cursor', b1.cur != null && b2.cur != null && b1.inView && b2.inView, `${b1.cur} / ${b2.cur}`);
await press('/');
await page.keyboard.type('pes');
await press('Enter');
b1 = await bkState();
check('books level: / filters, Enter keeps the cursor on the match', /Pessoal/.test(b1.cur ?? ''), JSON.stringify(b1));
await press('Escape');
await wait(150);
check('books level: Esc clears the filter first (still open)', await has('[data-testid=fx-books]'));
await press('f');
await wait(150);
check('books level: f hint mode', await has('[data-testid=hint-overlay]'));
await press('Escape');
await press('j');
await press('k');
for (let n = 0; n < 4 && !(await has('[data-testid=home-view]')); n++) {
  await press('Escape');
  await wait(350);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/esc-${n}.png` });
}
s = await state();
check('Esc chain returns to Início with focus on a row', (await has('[data-testid=home-view]')) && s.active.includes('@'), `active=${s.active}`);

if (errors.length) console.log('page errors:', errors.slice(0, 5));
console.log(`\n${fails} failing checks`);
await browser.close();
process.exit(0);
