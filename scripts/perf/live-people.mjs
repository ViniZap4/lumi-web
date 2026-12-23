// Several people on one kanban and one project (docs/CRDT-CLIENT-PROTOCOL.md
// §4.5): screenshots of both sides during a drag, how long a change takes to
// reach the other window, and what ten moving people cost per second. Needs:
//   MOCK_PM=1 MOCK_QV=1 MOCK_PEOPLE=1 node scripts/perf/mock-server.mjs 4798 &
//   node scripts/perf/live-people.mjs http://127.0.0.1:4798 <outdir>
import { chromium } from 'playwright-core';
import { homedir } from 'node:os';
import WebSocket from 'ws';
import * as Y from 'yjs';
import { Awareness, encodeAwarenessUpdate } from 'y-protocols/awareness';

const [BASE = 'http://127.0.0.1:4798', OUT = '.'] = process.argv.slice(2);
const exe = process.env.CHROME || `${homedir()}/Library/Caches/ms-playwright/chromium_headless_shell-1181/chrome-mac/headless_shell`;
const browser = await chromium.launch({ headless: true, executablePath: exe });
/** `hash` of lib/ops/core.ts: FNV-1a over the UTF-8 bytes. */
const hash = (t) => [...Buffer.from(t)].reduce((h, b) => Math.imul(h ^ b, 0x01000193) >>> 0, 0x811c9dc5).toString(16).padStart(8, '0');
let bad = 0;
const ok = (what, yes, more = '') => {
  if (!yes) bad++;
  console.log(`${yes ? 'ok  ' : 'FAIL'} ${what}${more ? ' ' + more : ''}`);
};

async function person(name, scheme = 'dark') {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: scheme, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
  await ctx.addInitScript(() => location.protocol === 'http:' && localStorage.setItem('lumi.v2.editor', JSON.stringify({ reminders: false })));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { bad++; console.error(`[${name}]`, e.message); });
  await page.goto(BASE + '/');
  await page.fill('#lumi-server-url', BASE);
  await page.fill('#lumi-username', name);
  await page.fill('#lumi-password', 'pw');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1500);
  await page.locator('button', { hasText: /^ok$/ }).first().click({ timeout: 1000 }).catch(() => {});
  return page;
}
async function see(page, sel) {
  await page.waitForSelector(sel, { timeout: 20000 }).catch(async (e) => {
    await page.screenshot({ path: `${OUT}/failed.png` });
    throw e;
  });
}
async function open(page, note, wait) {
  await page.evaluate((h) => (location.hash = h), `#/b/v1/n/${note}`);
  await see(page, wait);
  await page.waitForTimeout(1500);
}
const both = async (a, b, name) => {
  await Promise.all([a.screenshot({ path: `${OUT}/${name}-ana.png` }), b.screenshot({ path: `${OUT}/${name}-bia.png` })]);
};
const centre = async (page, sel) => {
  const r = await page.locator(sel).first().boundingBox();
  if (!r) throw new Error('not there: ' + sel);
  return [r.x + r.width / 2, r.y + r.height / 2, r];
};
const count = (page, sel) => page.locator(sel).count();
const GHOST = '[data-testid=peer-ghost]';
const MARK = '[data-testid=peer-mark]';

let ana = await person('ana');
let bia = await person('bia', 'light');
// The shell takes the first address of a session: a new one for each note.
async function again() {
  await Promise.all([ana, bia].map((p) => p.context().close()));
  ana = await person('ana');
  bia = await person('bia', 'light');
}

// ---- a kanban note ------------------------------------------------------------
await Promise.all([open(ana, 'qv-board', '[data-testid=kanban-board]'), open(bia, 'qv-board', '[data-testid=kanban-board]')]);
await Promise.all([ana, bia].map((p) => p.waitForSelector(MARK, { timeout: 8000 }).catch(() => {})));
ok('kanban: each sees the other', (await count(ana, MARK)) === 1 && (await count(bia, MARK)) === 1);
ok('kanban: a disc in the bar', (await count(bia, '[data-testid=peer-disc]')) === 1);
const lanes = await ana.$$eval('[data-lane-index]', (els) => els.map((e) => ({ i: e.dataset.laneIndex, n: e.querySelectorAll('[data-card-index]').length })));
const from = lanes.find((l) => l.n > 0).i;
const to = lanes.find((l) => l.i !== from).i;
async function lift(page, sel, target, dx = 0, dy = 0) {
  const [x, y] = await centre(page, sel);
  const [tx, , tr] = await centre(page, target);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 12, y + 6, { steps: 4 });
  await page.mouse.move(tx + dx, tr.y + 70 + dy, { steps: 12 });
  await page.waitForTimeout(450);
}
await lift(ana, `[data-lane-index="${from}"] [data-card-index="0"]`, `[data-lane-index="${to}"]`);
ok('kanban: the drag is a ghost in the other window', (await count(bia, GHOST)) === 1);
await both(ana, bia, 'kanban-drag');
await ana.keyboard.press('Escape');
await ana.mouse.up();
await bia.waitForTimeout(400);
ok('kanban: Esc leaves no ghost', (await count(bia, GHOST)) === 0);
await lift(ana, `[data-lane-index="${from}"] [data-card-index="0"]`, `[data-lane-index="${to}"]`);
await ana.mouse.up();
await bia.waitForTimeout(500);
ok('kanban: the drop leaves no ghost, both have the card', (await count(bia, GHOST)) === 0 && (await count(bia, `[data-lane-index="${to}"] [data-card-index]`)) === (await count(ana, `[data-lane-index="${to}"] [data-card-index]`)));
// A flow board: the columns stay where they are while a card is dragged, and
// it lands in the one under it, also of two over each other (Bia's window is
// as wide as Ana's).
const spots = (p) => p.$$eval('[data-flow-lane]', (els) => Object.fromEntries(els.map((e) => { const r = e.getBoundingClientRect(); return [e.dataset.flowLane, [Math.round(r.left), Math.round(r.top)]]; })));
const flowLane = (t) => `[data-flow-lane="${t}"]`;
const laneOf = (p, text) => p.evaluate((t) => [...document.querySelectorAll('[data-flow-lane] [data-card-index]')].find((e) => e.textContent.includes(t))?.closest('[data-flow-lane]').dataset.flowLane, text);
for (const [card, column] of [['Escrever o post', 'Reprovado'], ['Escrever o post', 'A fazer']]) {
  const was = await spots(ana);
  await lift(ana, `[data-card-index]:has-text("${card}")`, flowLane(column), 0, -20);
  const now = await spots(ana);
  // Only what stands under a growing column may go down.
  ok(`flow: no column moves aside for ${card}`, Object.keys(was).length === 6 && Object.keys(was).every((k) => Math.abs(was[k][0] - now[k][0]) <= 1), JSON.stringify([was, now]));
  const over = await bia.evaluate((g) => document.querySelector(g)?.closest('[data-flow-lane]')?.dataset.flowLane, GHOST);
  ok(`flow: the ghost is over ${column} in the other window`, over === column, String(over));
  await both(ana, bia, `flow-card-${column === 'Reprovado' ? 'stacked' : 'back'}`);
  await ana.mouse.up();
  await bia.waitForTimeout(700);
  ok(`flow: ${card} lands in ${column}, in both windows`, (await laneOf(ana, card)) === column && (await laneOf(bia, card)) === column, `${await laneOf(ana, card)} ${await laneOf(bia, card)}`);
}
// Columns are moved in Editar only.
await ana.locator('button', { hasText: /^Editar$/ }).first().click();
await ana.waitForTimeout(500);
const heads = async () => (await (await fetch(`${BASE}/api/vaults/v1/notes/qv-board/content`)).json()).body.split('\n').filter((l) => l.startsWith('## ')).map((l) => l.slice(3));
const text = await heads();
const [hx, hy] = await centre(ana, `${flowLane('Backlog')} .kb-lane-head`);
await ana.mouse.move(hx - 60, hy);
await ana.mouse.down();
await ana.mouse.move(hx - 40, hy + 4, { steps: 4 });
await ana.waitForTimeout(400);
await ana.mouse.move(hx + 420, hy + 4, { steps: 12 });
await ana.waitForTimeout(450);
await both(ana, bia, 'flow-column');
await ana.mouse.up();
await ana.waitForTimeout(1200);
const after = await heads();
ok('flow: a whole column is still dragged', after.length === text.length && after.indexOf('Backlog') > text.indexOf('Backlog') && [...after].sort().join() === [...text].sort().join(), JSON.stringify(after));
// Leaving in the middle of a drag.
await lift(ana, `[data-lane-index="${to}"] [data-card-index="0"]`, `[data-lane-index="${from}"]`);
await ana.goto('about:blank');
await bia.waitForTimeout(700);
ok('kanban: who leaves in the middle of a drag leaves nothing', (await count(bia, `${GHOST}, ${MARK}, [data-testid=peer-disc]`)) === 0);

// ---- a project -----------------------------------------------------------------
await again();
const rooms = { open: 0, most: 0, all: 0 };
bia.on('websocket', (w) => {
  if (!w.url().includes('qv-project')) return;
  rooms.all++;
  rooms.most = Math.max(rooms.most, ++rooms.open);
  w.on('close', () => rooms.open--);
});
await Promise.all([open(ana, 'qv-project', '[data-testid=project2-view]'), open(bia, 'qv-project', '[data-testid=project2-view]')]);
for (const p of [ana, bia]) await p.locator('[data-testid=project2-view]').focus();
await Promise.all([ana, bia].map((p) => see(p, '[data-testid=flow-board] [data-card]')));
// Nobody is on an issue until the first key.
for (const p of [ana, bia]) await p.keyboard.press('j');
await Promise.all([ana, bia].map((p) => p.waitForSelector(MARK, { timeout: 8000 }).catch(() => {})));
ok('project: each sees the other', (await count(ana, MARK)) >= 1 && (await count(bia, MARK)) >= 1);
const cards = await ana.$$eval('[data-stage]', (els) => els.map((e) => ({ id: e.dataset.stage, cards: [...e.querySelectorAll('[data-card]')].map((c) => c.dataset.card) })));
const src = cards.find((s) => s.cards.length > 1);
const dst = cards.find((s) => s.id !== src.id && s.cards.length > 0 && s.id !== '~other');
const cardSel = (p) => `[data-card="${p.replace(/"/g, '\\"')}"]`;
await lift(ana, cardSel(src.cards[0]), `[data-stage="${dst.id}"]`);
ok('project: the drag is a ghost in the other window', (await count(bia, GHOST)) === 1);
await both(ana, bia, 'project-drag');
const t0 = Date.now();
await ana.mouse.up();
await bia.waitForSelector(`[data-stage="${dst.id}"] ${cardSel(src.cards[0])}`, { timeout: 8000 }).catch(() => {});
console.log(`     project: the dropped card was in the other window after ${Date.now() - t0} ms`);
await bia.waitForTimeout(300);
ok('project: the drop leaves no ghost', (await count(bia, GHOST)) === 0);
ok('project: the keys stay with the board after a drag', await ana.evaluate(() => document.activeElement?.dataset.testid === 'project2-view'));
// Delay of a move by keyboard, ten times, apart and one after the other.
async function delays(gap, n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const card = await ana.evaluate(() => document.querySelector('[data-testid=flow-board] [aria-selected=true]').closest('[data-card]').dataset.card);
    const stage = (p) => p.evaluate((c) => [...document.querySelectorAll('[data-card]')].find((e) => e.dataset.card === c)?.closest('[data-stage]')?.dataset.stage, card);
    const was = await stage(bia);
    const seen = bia.evaluate(([c, w]) => new Promise((done) => {
      const at = () => [...document.querySelectorAll('[data-card]')].find((e) => e.dataset.card === c)?.closest('[data-stage]')?.dataset.stage;
      const t = setInterval(() => { if (at() !== w) { clearInterval(t); done(Date.now()); } }, 5);
      setTimeout(() => { clearInterval(t); done(0); }, 9000);
    }), [card, was]);
    const start = Date.now();
    await ana.keyboard.press(i % 2 ? 'H' : 'L');
    const end = await seen;
    if (end) out.push(end - start);
    else console.log('     (no move seen)', card, was, await stage(ana));
    await ana.waitForTimeout(gap);
  }
  return out.sort((x, y) => x - y);
}
const say = (l) => `min ${l[0]} median ${l[l.length >> 1]} max ${l[l.length - 1]} ms (${l.length})`;
for (const [what, gap] of [['3 s apart', 3000], ['one after the other', 0]]) {
  const took = await delays(gap, 8);
  ok(`project: 8 moves by one person, ${what}, are seen by the other`, took.length === 8, took.length ? say(took) : '');
}

// Both move one issue: bia holds it while ana moves it away.
const held = await bia.evaluate((id) => document.querySelector(`[data-stage="${id}"] [data-card]`).dataset.card, src.id);
await lift(bia, cardSel(held), `[data-stage="${dst.id}"]`);
await ana.locator(cardSel(held)).click();
await ana.keyboard.press('L');
await bia.waitForTimeout(1200);
ok('project: the card in the hand stays while somebody moves it', (await count(bia, cardSel(held))) === 1);
await bia.mouse.up();
await bia.waitForTimeout(700);
await both(ana, bia, 'project-same-issue');
const words = async (p) => (await p.locator('body').innerText()).split('\n').filter((l) => /outra pessoa/.test(l));
console.log('     bia is told:', await words(bia), '\n     ana is told:', await words(ana));
await ana.waitForTimeout(2500);
const where = (p) => p.evaluate((c) => [...document.querySelectorAll('[data-card]')].find((e) => e.dataset.card === c)?.closest('[data-stage]')?.dataset.stage, held);
ok('project: both windows end on the same column', (await where(ana)) === (await where(bia)), String(await where(ana)));

for (const [key, name] of [['2', 'list'], ['3', 'tree'], ['4', 'cycle'], ['5', 'roadmap'], ['6', 'reports']]) {
  for (const p of [ana, bia]) await p.keyboard.press(key);
  await ana.keyboard.press('j');
  await bia.waitForTimeout(1300);
  console.log(`     view ${await bia.getAttribute('[data-testid=project2-view]', 'data-view')}: ${await count(bia, MARK)} outline(s), ${await count(bia, '[data-testid=peer-disc]')} disc(s)`);
  if (name === 'list') await both(ana, bia, `project-${await bia.getAttribute('[data-testid=project2-view]', 'data-view')}`);
}
ok('project: one socket for the room, opened once', rooms.most === 1 && rooms.all === 1, JSON.stringify(rooms));

// ---- ten people who move, on the kanban --------------------------------------------
await again();
await open(bia, 'qv-board', '[data-testid=kanban-board]');
const raw = await (await fetch(`${BASE}/api/vaults/v1/notes/qv-board/content`)).json();
const lines = raw.body.split('\n');
const refs = lines.filter((l) => /^- \[/.test(l)).map((l) => hash(l) + ':0');
const cols = lines.filter((l) => /^## /.test(l)).map((l) => hash(l.slice(3).trim()) + ':0');
const cdp = await bia.context().newCDPSession(bia);
await cdp.send('Performance.enable');
async function cost(ms) {
  const get = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
  const a = await get();
  const frames = await bia.evaluate((d) => new Promise((done) => {
    const out = [];
    let last = performance.now();
    const end = last + d;
    const f = (t) => { out.push(t - last); last = t; if (t < end) requestAnimationFrame(f); else done(out.sort((x, y) => x - y)); };
    requestAnimationFrame(f);
  }), ms);
  const b = await get();
  const each = (k) => (((b[k] - a[k]) * 1000) / frames.length).toFixed(2);
  return `task ${each('TaskDuration')} ms, script ${each('ScriptDuration')}, layout ${each('LayoutDuration')}, style ${each('RecalcStyleDuration')} per frame; frame p95 ${frames[Math.floor(frames.length * 0.95)].toFixed(1)} max ${frames.at(-1).toFixed(1)} ms`;
}
console.log('     nobody:', await cost(5000));
const people = [];
for (let i = 0; i < 10; i++) {
  const aw = new Awareness(new Y.Doc());
  aw.setLocalState({ user: { name: `Pessoa ${i + 1}`, color: ['#7aa2f7', '#bb9af7', '#7dcfff', '#9ece6a', '#e0af68'][i % 5] } });
  const ws = new WebSocket(`${BASE.replace('http', 'ws')}/api/vaults/v1/notes/qv-board/sync`);
  await new Promise((r) => ws.on('open', r));
  const send = () => {
    const u = encodeAwarenessUpdate(aw, [aw.clientID]);
    const head = [1];
    let n = u.length;
    for (; n > 127; n >>= 7) head.push((n & 127) | 128);
    ws.send(Buffer.from([...head, n, ...u]));
  };
  let k = i;
  const timer = setInterval(() => {
    k++;
    const card = refs[i % refs.length];
    aw.setLocalStateField('at', { v: 'board', card, drag: { card, col: cols[k % cols.length], before: refs[(k * 3) % refs.length] } });
    send();
  }, 100);
  people.push(() => { clearInterval(timer); ws.close(); aw.destroy(); });
}
await bia.waitForTimeout(1500);
await bia.screenshot({ path: `${OUT}/kanban-ten-bia.png` });
console.log('     ten who drag, 10 moves a second each:', await cost(5000));
for (const stop of people) stop();
await bia.waitForTimeout(500);
ok('ten people gone: nothing stays', (await count(bia, `${GHOST}, ${MARK}`)) === 0);
await browser.close();
console.log(bad ? `${bad} FAILED` : 'all ok');
process.exit(bad ? 1 : 0);
