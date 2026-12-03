// Kanban card drag probe (batch 12-03, owner: "o drag e drop do web não
// está muito bom, o efeito, a responsividade"). Drags a card of the
// "Exemplos" board through every lane and back, one pointer move per
// ~8 ms (a 120 Hz mouse), and reports:
//   - frame times (rAF deltas) and long tasks while dragging;
//   - main-thread cost per pointermove (handler + style + layout, from a
//     devtools.timeline trace) and forced reflows (Layout inside JS);
//   - DOM mutations per move on the board (what re-renders) vs the ghost;
//   - ghost lag: pointer → ghost box distance at the next frame;
//   - slot flips: how often the placeholder changes place (jitter).
// Needs the mock with MOCK_EXEMPLOS=1:
//   MOCK_EXEMPLOS=1 node scripts/perf/mock-server.mjs 4791 &
//   node scripts/perf/kanban-drag-perf.mjs http://127.0.0.1:4791 [--cpu 4] [--json out.json]
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const args = process.argv.slice(2);
const BASE = args[0] || 'http://127.0.0.1:4791';
const cpu = args.includes('--cpu') ? Number(args[args.indexOf('--cpu') + 1]) : 1;
const jsonOut = args.includes('--json') ? args[args.indexOf('--json') + 1] : null;
const traceOut = args.includes('--trace') ? args[args.indexOf('--trace') + 1] : null;
const exe = process.env.CHROME || '/Users/vinizap/Library/Caches/ms-playwright/chromium-1181/chrome-mac/Chromium.app/Contents/MacOS/Chromium';
const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(exe) ? exe : undefined });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
const page = await ctx.newPage();
await page.addInitScript(() => {
  const P = (window.__dp = { frames: [], longs: [], moves: 0, boardMut: 0, ghostMut: 0, lag: [], slots: 0, on: false });
  try {
    new PerformanceObserver((l) => { if (P.on) for (const e of l.getEntries()) P.longs.push(e.duration); }).observe({ type: 'longtask', buffered: false });
  } catch {}
  let last = 0;
  const tick = (t) => {
    if (P.on && last) P.frames.push(t - last);
    last = t;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  // Ghost lag (pass 2 only): after the frame that handled a move paints,
  // where is the grab point of the ghost's visible card vs that move's
  // pointer? A 0×0 probe sits at the grab point inside the ghost card, so
  // scale and lean around the grab point are accounted for exactly.
  addEventListener('pointermove', (e) => {
    if (!P.on) return;
    P.moves++;
    if (!P.lagOn) return;
    const at = { x: e.clientX, y: e.clientY, n: P.moves };
    requestAnimationFrame(() => setTimeout(() => {
      if (P.moves !== at.n) return; // a newer move: this frame showed that one
      const g = document.querySelector('[data-testid=kanban-ghost]');
      if (!g || !P.grab) return;
      const vis = g.querySelector('.kb-ghost-card') ?? g;
      let probe = vis.querySelector(':scope > i.__probe');
      if (!probe) {
        probe = document.createElement('i');
        probe.className = '__probe';
        const cs = getComputedStyle(vis);
        probe.style.cssText = `position:absolute;width:0;height:0;left:${P.grab.ox - parseFloat(cs.borderLeftWidth)}px;top:${P.grab.oy - parseFloat(cs.borderTopWidth)}px`;
        vis.append(probe);
        return;
      }
      const r = probe.getBoundingClientRect();
      P.lag.push(Math.hypot(r.left - at.x, r.top - at.y));
    }, 0));
  }, true);
  const mo = new MutationObserver((recs) => {
    if (!P.on) return;
    for (const r of recs) {
      const t = r.target instanceof Element ? r.target : r.target.parentElement;
      if (t?.closest?.('[data-testid=kanban-ghost]')) P.ghostMut++;
      else if (t?.closest?.('.kb-lanes')) {
        P.boardMut++;
        if (r.type === 'childList' && [...r.addedNodes].some((n) => n instanceof Element && n.classList.contains('kb-card-ph'))) P.slots++;
      }
    }
  });
  addEventListener('DOMContentLoaded', () => mo.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true }));
});
const wait = (ms) => page.waitForTimeout(ms);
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
if (cpu > 1) await (await ctx.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: cpu });

const pct = (xs, p) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
};

async function dragOnce() {
  const card = page.locator('.kb-card').filter({ hasText: 'Sincronização offline' }).first();
  const a = await card.boundingBox();
  const lanes = await page.locator('.kb-lane').evaluateAll((ls) => ls.map((l) => { const r = l.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }));
  const x0 = a.x + 40, y0 = a.y + 12;
  await page.evaluate(({ ox, oy, w, h }) => (window.__dp.grab = { ox, oy, w, h }), { ox: 40, oy: 12, w: a.width, h: a.height });
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  // Path: wiggle across the card boundaries of lane 0, then sweep right
  // through every lane, then back to lane 1, and drop.
  const pts = [];
  const l0 = lanes[0];
  for (let i = 0; i <= 40; i++) pts.push([x0 + ((l0.x + l0.w / 2 - x0) * i) / 40, y0 + ((l0.y + 70 - y0) * i) / 40]);
  for (let i = 0; i <= 80; i++) pts.push([l0.x + l0.w / 2 + Math.sin(i / 4) * 6, l0.y + 70 + i * 3]);
  const last = lanes[lanes.length - 1];
  const [sx, sy] = pts[pts.length - 1];
  for (let i = 1; i <= 120; i++) pts.push([sx + ((last.x + last.w / 2 - sx) * i) / 120, sy + ((last.y + 120 - sy) * i) / 120 + Math.sin(i / 3) * 4]);
  const l1 = lanes[1];
  const [tx, ty] = pts[pts.length - 1];
  for (let i = 1; i <= 80; i++) pts.push([tx + ((l1.x + l1.w / 2 - tx) * i) / 80, ty + ((l1.y + 90 - ty) * i) / 80]);
  for (const [x, y] of pts) {
    await page.mouse.move(x, y);
    await wait(8);
  }
  await page.mouse.up();
  await wait(700);
  // Put it back (undo), so every rep starts from the same board.
  await page.keyboard.press('u');
  await wait(400);
}

// Warm-up (lazy chunks, JIT).
await dragOnce();
await page.evaluate(() => Object.assign(window.__dp, { frames: [], longs: [], moves: 0, boardMut: 0, ghostMut: 0, lag: [], slots: 0, on: true, lagOn: false }));
await browser.startTracing(page, { categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline'] });
const reps = 3;
for (let i = 0; i < reps; i++) await dragOnce();
const traceBuf = await browser.stopTracing();
if (traceOut) fs.writeFileSync(traceOut, traceBuf);
const trace = JSON.parse(traceBuf.toString('utf8'));
const r = await page.evaluate(() => { const P = window.__dp; P.on = false; return { ...P, lag: [] }; });
// Pass 2: ghost lag only (it reads layout after each painted frame).
await page.evaluate(() => Object.assign(window.__dp, { lag: [], on: true, lagOn: true }));
for (let i = 0; i < 2; i++) await dragOnce();
r.lag = await page.evaluate(() => { const P = window.__dp; P.on = false; P.lagOn = false; return P.lag; });

// ---- trace: per-pointermove main-thread cost + forced reflows ------------------
const evs = (trace.traceEvents ?? trace).filter((e) => e.ph === 'X' || e.ph === 'B' || e.ph === 'E');
// The renderer main thread = the one with the most EventDispatch events.
const byTid = new Map();
for (const e of evs) if (e.name === 'EventDispatch') byTid.set(`${e.pid}:${e.tid}`, (byTid.get(`${e.pid}:${e.tid}`) ?? 0) + 1);
const main = [...byTid.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
const mt = evs.filter((e) => `${e.pid}:${e.tid}` === main && e.ph === 'X').sort((a, b) => a.ts - b.ts);
const moveCost = [];
const js = [];
for (const e of mt) {
  if (e.name === 'EventDispatch' && e.args?.data?.type === 'pointermove') moveCost.push(e.dur / 1000);
  if (e.name === 'EventDispatch' || e.name === 'FireAnimationFrame' || e.name === 'FunctionCall' || e.name === 'RunMicrotasks' || e.name === 'TimerFire') js.push(e);
}
const inside = (e) => js.some((j) => j.ts <= e.ts && e.ts + e.dur <= j.ts + j.dur);
const layouts = mt.filter((e) => e.name === 'Layout');
const styles = mt.filter((e) => e.name === 'UpdateLayoutTree' || e.name === 'RecalculateStyles');
const forced = layouts.filter(inside);
const forcedStyle = styles.filter(inside);
const by = {};
for (const e of forcedStyle) {
  const j = js.filter((j) => j.ts <= e.ts && e.ts + e.dur <= j.ts + j.dur).pop();
  const k = j.name === 'EventDispatch' ? `EventDispatch:${j.args?.data?.type}` : j.name;
  by[k] = (by[k] ?? 0) + e.dur / 1000;
}
if (process.env.DEBUG) console.log('forced style by caller (ms):', by);
const sum = (xs) => xs.reduce((n, e) => n + e.dur / 1000, 0);
const out = {
  cpu,
  moves: r.moves,
  frames: r.frames.length,
  frameP50: +pct(r.frames, 0.5).toFixed(2),
  frameP95: +pct(r.frames, 0.95).toFixed(2),
  frameMax: +Math.max(0, ...r.frames).toFixed(1),
  over16_7: r.frames.filter((f) => f > 17.5).length,
  longTasks: r.longs.length,
  maxLong: +Math.max(0, ...r.longs).toFixed(0),
  pointermoveP50: +pct(moveCost, 0.5).toFixed(3),
  pointermoveP95: +pct(moveCost, 0.95).toFixed(3),
  pointermoveMax: +Math.max(0, ...moveCost).toFixed(2),
  layouts: layouts.length,
  forcedLayouts: forced.length,
  forcedLayoutMs: +sum(forced).toFixed(1),
  forcedStyles: forcedStyle.length,
  forcedStyleMs: +sum(forcedStyle).toFixed(1),
  layoutMsTotal: +sum(layouts).toFixed(1),
  styleMsTotal: +sum(styles).toFixed(1),
  boardMutationsPerMove: +(r.boardMut / Math.max(1, r.moves)).toFixed(2),
  ghostMutationsPerMove: +(r.ghostMut / Math.max(1, r.moves)).toFixed(2),
  slotChanges: r.slots,
  ghostLagSamples: r.lag.length,
  ghostLagP50: +pct(r.lag, 0.5).toFixed(2),
  ghostLagP95: +pct(r.lag, 0.95).toFixed(2),
  ghostLagMax: +Math.max(0, ...r.lag).toFixed(1),
};
console.log(JSON.stringify(out, null, 1));
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(out, null, 1));
await browser.close();
