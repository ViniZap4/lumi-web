// Remote caret glide probe (DESIGN-LANGUAGE §6.6): a raw Yjs peer moves
// its cursor in a note the page has open in the editor; the page records
// the caret's on-screen position every frame. A glide shows intermediate
// positions between the old and new spot; a jump shows none.
//
//   node scripts/perf/mock-server.mjs 4793 &
//   node scripts/perf/caret-glide-probe.mjs http://127.0.0.1:4793 [mode=edit|readonly]
//
// Exits 1 when a pure awareness move (also one right after the peer
// typed) does not glide, or when the peer's typing animates the caret.
import { chromium } from 'playwright-core';
import WebSocket from 'ws';
import * as Y from 'yjs';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';

const [BASE = 'http://127.0.0.1:4793'] = process.argv.slice(2);
const NOTE = 'note-1';
const exe = process.env.CHROME || '/Users/vinizap/Library/Caches/ms-playwright/chromium_headless_shell-1181/chrome-mac/headless_shell';
const browser = await chromium.launch({ headless: true, executablePath: exe });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 820 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

await page.goto(BASE + '/');
await page.fill('#lumi-server-url', BASE);
await page.fill('#lumi-username', 'admin');
await page.fill('#lumi-password', 'pw');
await page.keyboard.press('Enter');
await page.waitForSelector('[data-testid=floating-explorer]', { timeout: 15000 });
await page.goto(`${BASE}/#/b/v1/n/${NOTE}`);
await wait(800);
await page.keyboard.press('Escape');
await page.keyboard.press('Meta+k');
await page.waitForSelector('[data-testid=command-palette] input, .palette input', { timeout: 5000 });
await page.keyboard.type('Edit note');
await wait(250);
await page.keyboard.press('Enter');
await page.waitForSelector('.cm-editor .cm-content', { timeout: 10000 });
await wait(1200);

// ---- the peer -------------------------------------------------------------------------------
const doc = new Y.Doc();
const text = doc.getText('content');
const aw = new awarenessProtocol.Awareness(doc);
const ws = new WebSocket(BASE.replace(/^http/, 'ws') + `/api/vaults/v1/notes/${NOTE}/sync`);
ws.binaryType = 'arraybuffer';
const send = (enc) => ws.send(encoding.toUint8Array(enc));
let synced = false;
ws.on('message', (data) => {
  const dec = decoding.createDecoder(new Uint8Array(data));
  const type = decoding.readVarUint(dec);
  if (type === 0) {
    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, 0);
    const t = syncProtocol.readSyncMessage(dec, enc, doc, 'remote');
    if (encoding.length(enc) > 1) send(enc);
    if (t === 1) synced = true;
  } else if (type === 1) awarenessProtocol.applyAwarenessUpdate(aw, decoding.readVarUint8Array(dec), 'remote');
});
await new Promise((r) => ws.on('open', r));
{
  const enc = encoding.createEncoder();
  encoding.writeVarUint(enc, 0);
  syncProtocol.writeSyncStep1(enc, doc);
  send(enc);
}
while (!synced) await wait(20);
doc.on('update', (u, origin) => {
  if (origin === 'remote') return;
  const enc = encoding.createEncoder();
  encoding.writeVarUint(enc, 0);
  syncProtocol.writeUpdate(enc, u);
  send(enc);
});
aw.on('update', ({ added, updated, removed }, origin) => {
  if (origin === 'remote') return;
  const enc = encoding.createEncoder();
  encoding.writeVarUint(enc, 1);
  encoding.writeVarUint8Array(enc, awarenessProtocol.encodeAwarenessUpdate(aw, added.concat(updated, removed)));
  send(enc);
});
aw.setLocalStateField('user', { name: 'Peer', color: '#ff5577', colorLight: '#ff557733' });
const moveTo = (i) => {
  const p = Y.createRelativePositionFromTypeIndex(text, i);
  aw.setLocalStateField('cursor', { anchor: p, head: p });
};
const lineStart = (n) => {
  const s = text.toString();
  let at = 0;
  for (let k = 0; k < n; k++) at = s.indexOf('\n', at) + 1;
  return at;
};

/** Record the caret's position each frame for `ms` while `act` runs. */
async function record(act, ms = 400) {
  await page.evaluate((ms) => {
    window.__track = [];
    const t0 = performance.now();
    // Sample AFTER the frame's rAF callbacks (CodeMirror's measure, the
    // spring clock) and paint: what the user saw.
    const mc = new MessageChannel();
    const sample = () => {
      const c = document.querySelector('.cm-ySelectionCaret');
      const r = c?.getBoundingClientRect();
      // Centre of the caret box: the arrival grow (scaleY about the
      // centre) does not move it, only a glide (translate) does.
      window.__track.push(r ? [Math.round(performance.now() - t0), +(r.left + r.width / 2).toFixed(1), +(r.top + r.height / 2).toFixed(1), c.style.transform || '', c.getAnimations().length] : [Math.round(performance.now() - t0), null, null]);
      if (performance.now() - t0 < ms) requestAnimationFrame(f);
    };
    mc.port1.onmessage = sample;
    const f = () => mc.port2.postMessage(0);
    requestAnimationFrame(f);
  }, ms);
  await wait(30);
  await act();
  await wait(ms + 50);
  return page.evaluate(() => window.__track);
}

/** Distinct positions strictly between the first and last sample, and
 *  the largest frame-to-frame step relative to the whole move (a glide
 *  that starts from the wrong place jumps first: a big step). */
function analyse(track) {
  const pts = track.filter((p) => p[1] != null);
  const a = pts[0];
  const b = pts[pts.length - 1];
  const between = new Set();
  let step = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const k = `${p[1]},${p[2]}`;
    if (k !== `${a[1]},${a[2]}` && k !== `${b[1]},${b[2]}`) between.add(k);
    if (i) step = Math.max(step, Math.hypot(p[1] - pts[i - 1][1], p[2] - pts[i - 1][2]));
  }
  const dist = Math.hypot(b[1] - a[1], b[2] - a[2]);
  return { from: a.slice(1, 3), to: b.slice(1, 3), intermediate: between.size, maxStep: +(dist ? step / dist : 0).toFixed(2), maxPx: Math.round(step) };
}

const results = [];
async function scenario(name, act, expectGlide) {
  const tr = await record(act);
  const r = analyse(tr);
  const ok = expectGlide ? r.intermediate >= 3 && (r.maxStep <= 0.35 || r.maxPx <= 40) : r.intermediate === 0;
  results.push({ name, ...r, ok });
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${JSON.stringify(r.from)} -> ${JSON.stringify(r.to)}, ${r.intermediate} intermediate frames, largest frame step ${r.maxPx}px = ${Math.round(r.maxStep * 100)}% of the move (want ${expectGlide ? '>= 3 frames, step <= 35% or <= 40px' : '0 frames'})`);
  if (!ok || process.env.VERBOSE) console.log('     ', JSON.stringify(tr));
  await wait(400);
}

moveTo(lineStart(2) + 4);
await wait(1200); // baseline
await scenario('move along a line', () => moveTo(lineStart(2) + 24), true);
await scenario('move down two lines', () => moveTo(lineStart(4) + 10), true);
await scenario('move up again', () => moveTo(lineStart(2) + 4), true);
// Interrupt a glide halfway: the second leg starts where the caret is.
await scenario('move, then move again mid-glide', async () => {
  moveTo(lineStart(4) + 30);
  await wait(90);
  moveTo(lineStart(2) + 12);
}, true);
await scenario('peer types (no glide)', () => {
  const at = Y.createAbsolutePositionFromRelativePosition(aw.getLocalState().cursor.head, doc).index;
  doc.transact(() => text.insert(at, 'x'));
  moveTo(at + 1);
}, false);
await scenario('pure move right after typing', () => moveTo(lineStart(6) + 8), true);
// Type a word one key at a time, then move at once.
for (let i = 0; i < 4; i++) {
  const at = Y.createAbsolutePositionFromRelativePosition(aw.getLocalState().cursor.head, doc).index;
  doc.transact(() => text.insert(at, 'y'));
  moveTo(at + 1);
  await wait(40);
}
await scenario('move 0 ms after a typing burst', () => moveTo(lineStart(2) + 20), true);
// vim NORMAL: the block caret (its own cell, label) glides the same way.
aw.setLocalStateField('mode', 'normal');
await wait(600);
await scenario('block caret (vim NORMAL) moves down', () => moveTo(lineStart(8) + 6), true);
await scenario('block caret moves along the line', () => moveTo(lineStart(8) + 30), true);

ws.close();
await browser.close();
if (errors.length) console.log('page errors:', errors);
process.exit(results.every((r) => r.ok) ? 0 : 1);
