// Assisted reading, Paced mode (docs/SPEC-LEITURA.md §2, §4, §5, §7, wave R0).
//
// A pacer that moves through the normal page: the note stays on screen and a
// tinted marker walks it token by token at the user's pace, with the guided
// scroll keeping the line at 38 % of the view. Everything about *when* comes
// from the pure model (./model.ts: tokens, delays, holds, time left, resume
// anchors); this file is the DOM and clock half.
//
// - The tree is read from the live reader DOM (./tree.ts keeps the element of
//   every block), so what is read is what is shown. Nothing is written to the
//   note, and the CRDT is never touched: reading is read-only.
// - Timing: a monotonic clock re-anchored per step (`due += ms`), never
//   `setInterval`. A paused session schedules no timer and no frame; a hidden
//   tab pauses and never resumes by itself.
// - The position is saved per note and device (./positions.ts), at most every
//   2 s while reading and on pause, exit and `visibilitychange`.
// Lazy chunk (entry.svelte.ts imports it on demand).

import { anchorFor, build, resolve, timeline, timeLeftOf, type Anchor, type Config, type Plan, type Step, type TokenSeg } from './model.ts';
import { liveRenderTree, SRC, type Block, type DocTree } from './tree.ts';
import { ReadingKeymap, type ReadingCommand } from './keys.ts';
import { positions } from './positions.ts';
import { readingUi, reading, resetReadingUi, type ReadingHost } from './entry.svelte.ts';
import { getSetting, setSetting } from '../settings/store.ts';
import { motionAllowed, scrollBehavior } from '../motion.ts';
import { viewLegend } from '../view-legend.svelte.ts';
import { relTime } from '../reltime.ts';
import { fmt } from '../i18n/core.svelte.ts';
import t from '../i18n/catalog/reading.ts';
import './reading.css';

const SAVE_EVERY_MS = 2000;
/** A pause or seek longer than this resets the speed ramp (§3.4). */
const RAMP_RESET_MS = 10_000;
/** Where the lit line rests while the page follows it (§7). */
const FOLLOW_AT = 0.38;
const LEAD_IN_MS = 350;

const S = (id: string): unknown => getSetting('appearance.reading.' + id);

function readConfig(lang: string): Config {
  const num = (id: string, d: number): number => (typeof S(id) === 'number' ? (S(id) as number) : d);
  const en = (id: string, d: string): string => (typeof S(id) === 'string' ? (S(id) as string) : d);
  return {
    wpm: num('wpm', 250),
    chunk: num('chunk', 1),
    pauseScale: num('pause-scale', 1),
    ramp: S('ramp') === true,
    rampMax: num('ramp-max', 375),
    code: en('code', 'unit') as Config['code'],
    table: en('table', 'unit') as Config['table'],
    footnotes: false,
    lang,
  };
}

/** The part of the config that changes the plan itself (the rest only the timeline). */
const planKey = (c: Config): string => [c.pauseScale, c.code, c.table, c.lang].join('|');

export function setWpmSetting(n: number): void {
  setSetting('appearance.reading.wpm', Math.max(60, Math.min(900, Math.round(n))));
}

interface BlockMap {
  el: Element;
  nodes: Text[];
  starts: number[];
  text: string;
  /** DOM text offset of each segment of the block (segment - first), -1 = not found. */
  tok: Int32Array;
}

interface Loc {
  rect: { top: number; left: number; width: number; height: number };
  /** The whole block is lit (a unit, or a token that could not be found). */
  whole: boolean;
}

const SKIP = 'a.md-anchor, sup.md-fn-ref, button, .md-copy, .md-code-head, script, style';
const BLOCKISH = new Set(['UL', 'OL', 'BLOCKQUOTE', 'PRE', 'TABLE', 'DETAILS']);

function textNodes(el: Element, from?: Node): Text[] {
  const out: Text[] = [];
  const w = document.createTreeWalker(el, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      if (n.nodeType === 1) {
        const e = n as Element;
        if (e.matches(SKIP)) return NodeFilter.FILTER_REJECT;
        // a nested block belongs to its own tree block (a list item's sub-list)
        if (e !== el && BLOCKISH.has(e.tagName) && el.tagName === 'LI') return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_SKIP;
      }
      if (from && n !== from && !from.contains(n) && !(from.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING)) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  for (let n = w.nextNode(); n; n = w.nextNode()) out.push(n as Text);
  return out;
}

class Session {
  plan!: Plan;
  doc!: DocTree;
  cfg!: Config;
  steps: Step[] = [];
  suffix: number[] = [];
  idx = 0;
  /** Reading tokens before each segment. */
  tokBefore = new Int32Array(0);
  blockOf = new Int32Array(0);
  sentenceStarts: number[] = [];
  headingStarts: number[] = [];
  maps = new Map<number, BlockMap | null>();

  running = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private due = 0;
  private rampRead = 0;
  private pausedAt = 0;
  private lastSave = 0;
  private loc: Loc | null = null;
  private scrollTarget = -1;

  private keymap = new ReadingKeymap();
  private pacer: HTMLElement;
  private sc: HTMLElement;
  private scPos: string | null = null;
  private legendOwner = {};
  private resumeSeg = 0;
  private ro: ResizeObserver | null = null;
  private mo: MutationObserver | null = null;
  private replanTimer: ReturnType<typeof setTimeout> | null = null;
  private relocate: number | null = null;
  private closed = false;

  constructor(private host: ReadingHost, private body: HTMLElement, sc: HTMLElement) {
    this.sc = sc;
    this.pacer = document.createElement('div');
    this.pacer.className = 'lumi-pacer';
    this.pacer.setAttribute('aria-hidden', 'true');
  }

  // ---- plan ----------------------------------------------------------------------

  /** (Re)build the tree and the plan from the live DOM. */
  replan(): void {
    this.doc = liveRenderTree(this.body);
    this.cfg = readConfig(this.host.lang());
    this.plan = build(this.doc, this.cfg);
    this.maps.clear();
    const n = this.plan.segs.length;
    this.tokBefore = new Int32Array(n + 1);
    for (let i = 0; i < n; i++) {
      const s = this.plan.segs[i]!;
      this.tokBefore[i + 1] = this.tokBefore[i]! + (s.seg === 'token' && s.kind !== 'marker' ? 1 : 0);
    }
    this.blockOf = new Int32Array(n).fill(-1);
    this.plan.blocks.forEach((b, bi) => {
      for (let i = b.first; i < b.end; i++) this.blockOf[i] = bi;
    });
    this.sentenceStarts = [];
    let boundary = true;
    let inBlock = -2;
    this.plan.segs.forEach((s, i) => {
      // a block start is a sentence start (a heading ends no sentence mark)
      if (this.blockOf[i] !== inBlock) {
        inBlock = this.blockOf[i]!;
        boundary = true;
      }
      if (s.seg === 'unit') {
        this.sentenceStarts.push(i);
        boundary = true;
      } else if (s.seg === 'token' && s.kind !== 'marker') {
        if (boundary) this.sentenceStarts.push(i);
        boundary = s.pause === 'sentence' || s.pause === 'soft' || s.pause === 'paragraph';
      }
    });
    this.headingStarts = this.plan.blocks.filter((b) => this.nodeAt(b.path)?.t === 'heading').map((b) => b.first);
  }

  private nodeAt(path: readonly number[]): Block | null {
    let node: Record<string, unknown> = { c: this.doc.c };
    for (const i of path) {
      if (i === -1) return node as Block;
      const next = node.t === 'list' ? (node.items as unknown[])?.[i] : (node.c as unknown[])?.[i];
      if (!next) return null;
      node = next as Record<string, unknown>;
    }
    return node as Block;
  }

  private sourceOf(path: readonly number[]): { el: Element; from?: Node } | null {
    const title = path[path.length - 1] === -1;
    const node = this.nodeAt(path);
    if (!node) return null;
    const src = SRC.get(node);
    if (!src) return null;
    if (title) return { el: src.el.querySelector('.md-callout-title') ?? src.el };
    return src;
  }

  private buildSteps(seg: number): void {
    this.steps = timeline(this.plan, this.cfg, seg, this.rampRead);
    this.suffix = new Array<number>(this.steps.length + 1).fill(0);
    for (let i = this.steps.length - 1; i >= 0; i--) this.suffix[i] = this.suffix[i + 1]! + this.steps[i]!.ms;
    this.idx = 0;
  }

  private get seg(): number {
    return this.steps[Math.min(this.idx, this.steps.length - 1)]?.from ?? 0;
  }

  // ---- the DOM side: where is a token on screen -------------------------------------

  private mapOf(bi: number): BlockMap | null {
    if (this.maps.has(bi)) return this.maps.get(bi) ?? null;
    const b = this.plan.blocks[bi];
    const src = b ? this.sourceOf(b.path) : null;
    let m: BlockMap | null = null;
    if (b && src) {
      const nodes = textNodes(src.el, src.from);
      const starts: number[] = [];
      let text = '';
      for (const n of nodes) {
        starts.push(text.length);
        text += n.data;
      }
      const tok = new Int32Array(b.end - b.first).fill(-1);
      let cursor = 0;
      for (let i = b.first; i < b.end; i++) {
        const s = this.plan.segs[i]!;
        if (s.seg !== 'token' || s.kind === 'marker') continue;
        const at = text.indexOf(s.text, cursor);
        if (at >= 0) {
          tok[i - b.first] = at;
          cursor = at + s.text.length;
        }
      }
      m = { el: src.el, nodes, starts, text, tok };
    }
    this.maps.set(bi, m);
    return m;
  }

  private rangeOf(m: BlockMap, a: number, z: number): Range | null {
    const find = (off: number): number => {
      let lo = 0;
      let hi = m.starts.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (m.starts[mid]! <= off) lo = mid;
        else hi = mid - 1;
      }
      return lo;
    };
    if (!m.nodes.length) return null;
    const ia = find(a);
    const iz = find(Math.max(a, z - 1));
    const r = document.createRange();
    try {
      r.setStart(m.nodes[ia]!, Math.min(a - m.starts[ia]!, m.nodes[ia]!.length));
      r.setEnd(m.nodes[iz]!, Math.min(z - m.starts[iz]!, m.nodes[iz]!.length));
    } catch {
      return null;
    }
    return r;
  }

  private rectOf(r: DOMRect | undefined | null): Loc['rect'] | null {
    return r && (r.width > 0 || r.height > 0) ? { top: r.top, left: r.left, width: r.width, height: r.height } : null;
  }

  /** Where segments [a, z] (one block) are, in viewport coordinates. */
  private locateSegs(a: number, z: number): Loc | null {
    const bi = this.blockOf[a] ?? -1;
    const b = this.plan.blocks[bi];
    if (!b) return null;
    const m = this.mapOf(bi);
    if (!m) return null;
    const first = this.plan.segs[a]!;
    if (first.seg === 'token' && first.kind !== 'marker') {
      const sa = m.tok[a - b.first]!;
      const zs = this.plan.segs[z] as TokenSeg;
      const sz = m.tok[z - b.first]!;
      if (sa >= 0 && sz >= 0) {
        const range = this.rangeOf(m, sa, sz + zs.text.length);
        const rect = range ? this.rectOf(range.getClientRects()[0] ?? range.getBoundingClientRect()) : null;
        if (rect) return { rect, whole: false };
      }
    }
    const rect = this.rectOf(m.el.getBoundingClientRect());
    return rect ? { rect, whole: true } : null;
  }

  private locateStep(st: Step): Loc | null {
    if (st.kind === 'chunk') return this.locateSegs(st.from, st.to - 1);
    if (st.kind === 'unit') return this.locateSegs(st.from, st.from);
    // a hold is a still frame on the block it frames
    const s = this.plan.segs[st.from] as { at?: string };
    const n = s.at === 'after' ? st.from - 1 : st.from + 1;
    const near = this.plan.segs[n];
    if (near && this.blockOf[n] === this.blockOf[st.from]) return this.locateSegs(n, n);
    return this.locateSegs(st.from, st.from);
  }

  private rectOfSeg(i: number): Loc['rect'] | null {
    return this.locateSegs(i, i)?.rect ?? null;
  }

  // ---- the pacer -----------------------------------------------------------------------

  private place(loc: Loc | null, ms: number): void {
    const p = this.pacer;
    this.loc = loc;
    if (!loc) {
      delete p.dataset.on;
      return;
    }
    const sr = this.sc.getBoundingClientRect();
    const pad = loc.whole ? 4 : 2;
    const x = loc.rect.left - sr.left + this.sc.scrollLeft - pad;
    const y = loc.rect.top - sr.top + this.sc.scrollTop - 1;
    p.style.width = `${loc.rect.width + pad * 2}px`;
    p.style.height = `${loc.rect.height + 2}px`;
    if (motionAllowed()) {
      p.style.transition = `transform ${Math.max(60, Math.min(260, Math.round(ms * 0.6)))}ms var(--spring-snappy), opacity var(--dur-fast, 140ms) var(--ease, ease)`;
      p.style.transform = `translate(${x}px, ${y}px)`;
    } else {
      p.style.transition = 'none';
      p.style.transform = 'none';
      p.style.left = `${x}px`;
      p.style.top = `${y}px`;
    }
    p.toggleAttribute('data-whole', loc.whole);
    p.dataset.on = '';
    // guided scroll: keep the lit line near 38 % of the view (§7)
    const h = this.sc.clientHeight;
    const rel = loc.rect.top - sr.top;
    if (h > 0 && (rel < h * 0.18 || rel > h * 0.66)) {
      const top = Math.max(0, this.sc.scrollTop + rel - h * FOLLOW_AT);
      if (Math.abs(top - this.scrollTarget) > 24) {
        this.scrollTarget = top;
        if (typeof this.sc.scrollTo === 'function') this.sc.scrollTo({ top, behavior: scrollBehavior() });
        else this.sc.scrollTop = top;
      }
    }
  }

  private show(): void {
    const st = this.steps[this.idx];
    if (!st) return;
    this.place(this.locateStep(st), st.ms);
    this.pacer.toggleAttribute('data-paused', !this.running);
    this.publish();
  }

  /** Progress, time left and the saved position (the UI updates are cheap
   *  state writes; the bar itself is throttled by the pill). */
  private publish(): void {
    const total = this.plan.tokens || 1;
    const seg = this.seg;
    readingUi.progress = Math.min(1, this.tokBefore[Math.min(seg, this.tokBefore.length - 1)]! / total);
    readingUi.leftS = timeLeftOf(this.suffix[Math.min(this.idx, this.suffix.length - 1)] ?? 0);
    readingUi.wpm = this.cfg.wpm;
    if (this.running && performance.now() - this.lastSave >= SAVE_EVERY_MS) this.persist();
  }

  // ---- the clock -----------------------------------------------------------------------

  private clear(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private run(lead = 0): void {
    if (this.closed) return;
    this.running = true;
    readingUi.paused = false;
    readingUi.ended = false;
    this.due = performance.now() + lead;
    this.clear();
    this.arm(lead);
  }

  /** Show the current step now (after the lead-in) and schedule the next. */
  private arm(lead: number): void {
    if (lead > 0) {
      this.show();
      this.timer = setTimeout(() => this.tick(), lead);
    } else this.tick();
  }

  private tick(): void {
    if (this.closed || !this.running) return;
    while (this.steps[this.idx]?.kind === 'marker') this.idx++;
    const st = this.steps[this.idx];
    if (!st) return this.finish();
    this.show();
    if (st.kind === 'chunk') this.rampRead += st.to - st.from;
    const now = performance.now();
    // re-anchored per step; a throttled tab never bursts to catch up
    this.due = this.due < now - st.ms ? now + st.ms : this.due + st.ms;
    this.timer = setTimeout(() => {
      this.idx++;
      this.tick();
    }, Math.max(0, this.due - now));
  }

  private finish(): void {
    this.clear();
    this.running = false;
    readingUi.paused = true;
    readingUi.ended = true;
    readingUi.progress = 1;
    readingUi.leftS = 0;
    this.pacer.setAttribute('data-paused', '');
    if (this.host.key) void positions.remove(this.host.key);
  }

  pause(): void {
    if (!this.running) return;
    this.clear();
    this.running = false;
    this.pausedAt = performance.now();
    readingUi.paused = true;
    this.pacer.toggleAttribute('data-paused', true);
    this.persist();
  }

  resume(): void {
    if (this.running || readingUi.resumeAgo) return;
    if (readingUi.ended) return this.goSeg(0, true);
    this.reconfigure();
    // a long pause resets the ramp (§3.4)
    if (performance.now() - this.pausedAt > RAMP_RESET_MS) {
      this.rampRead = 0;
      this.buildSteps(this.seg);
    }
    this.pacer.toggleAttribute('data-paused', false);
    this.run();
  }

  toggle(): void {
    if (this.running) this.pause();
    else this.resume();
  }

  /** Settings changed (mid-session, e.g. by `:ppm`): re-plan from the lit token. */
  private reconfigure(): void {
    const next = readConfig(this.host.lang());
    const same = planKey(next) === planKey(this.cfg);
    const at = this.seg;
    if (same) {
      this.cfg = next;
      this.buildSteps(at);
      this.publish();
      return;
    }
    const anchor = anchorFor(this.plan, at);
    this.replan();
    this.buildSteps(resolve(this.plan, anchor).seg);
    this.show();
  }

  // ---- moves ---------------------------------------------------------------------------

  /** Jump to segment `seg`; keeps running when it was running. */
  goSeg(seg: number, forceRun = false): void {
    const last = this.plan.segs.length - 1;
    seg = Math.max(0, Math.min(seg, last));
    const was = this.running || forceRun;
    this.clear();
    this.running = false;
    this.rampRead = 0;
    this.buildSteps(seg);
    readingUi.ended = false;
    if (was) this.run();
    else {
      this.pacer.toggleAttribute('data-paused', true);
      this.show();
    }
  }

  private announce(from: number): void {
    const next = this.sentenceStarts.find((s) => s > from) ?? this.plan.segs.length;
    const words: string[] = [];
    for (let i = from; i < next; i++) {
      const s = this.plan.segs[i]!;
      if (s.seg === 'token' && s.kind !== 'marker') words.push(s.text);
      else if (s.seg === 'unit') words.push(s.alt || s.unit);
    }
    readingUi.announce = words.join(' ');
  }

  private moveTo(seg: number): void {
    this.goSeg(seg);
    this.announce(this.seg);
  }

  moveSentence(n: number): void {
    const cur = this.seg;
    const ss = this.sentenceStarts;
    if (n > 0) {
      const next = ss.find((s) => s > cur);
      if (next === undefined) return this.goSeg(this.plan.segs.length - 1);
      this.moveTo(next);
    } else {
      let prev = 0;
      for (const s of ss) if (s < cur) prev = s;
      this.moveTo(prev);
    }
  }

  /** j/k in Paced: the next or previous visual line (guided scroll by line). */
  moveLine(n: number): void {
    const cur = this.seg;
    const here = this.loc?.rect ?? this.rectOfSeg(cur);
    if (!here) return this.moveSentence(n);
    const tol = Math.max(4, here.height * 0.5);
    const readable = (i: number): boolean => {
      const s = this.plan.segs[i]!;
      return (s.seg === 'token' && s.kind !== 'marker') || s.seg === 'unit';
    };
    const N = this.plan.segs.length;
    let found = -1;
    if (n > 0) {
      for (let i = cur + 1, k = 0; i < N && k < 160; i++) {
        if (!readable(i)) continue;
        k++;
        const r = this.rectOfSeg(i);
        if (r && r.top > here.top + tol) {
          found = i;
          break;
        }
      }
    } else {
      let line = -Infinity;
      for (let i = cur - 1, k = 0; i >= 0 && k < 320; i--) {
        if (!readable(i)) continue;
        k++;
        const r = this.rectOfSeg(i);
        if (!r) continue;
        if (line === -Infinity) {
          if (r.top < here.top - tol) {
            line = r.top;
            found = i;
          }
        } else if (Math.abs(r.top - line) <= tol) found = i;
        else break;
      }
    }
    if (found < 0) return this.moveSentence(n);
    this.moveTo(found);
  }

  moveSection(n: number): void {
    const cur = this.seg;
    const hs = this.headingStarts;
    if (n > 0) {
      const next = hs.find((s) => s > cur);
      if (next !== undefined) this.moveTo(next);
    } else {
      let prev = -1;
      for (const s of hs) if (s < cur) prev = s;
      this.moveTo(prev < 0 ? 0 : prev);
    }
  }

  moveParagraph(n: number): void {
    const cur = this.seg;
    const starts = this.plan.blocks.map((b) => b.first);
    if (n > 0) {
      const next = starts.find((s) => s > cur);
      if (next !== undefined) this.moveTo(next);
    } else {
      let prev = 0;
      for (const s of starts) if (s < cur) prev = s;
      this.moveTo(prev);
    }
  }

  setWpm(n: number): void {
    setWpmSetting(n);
    this.cfg = readConfig(this.host.lang());
    readingUi.wpm = this.cfg.wpm;
    const at = this.seg;
    const was = this.running;
    this.clear();
    this.buildSteps(at);
    if (was) {
      this.running = false;
      this.run();
    } else this.publish();
    this.host.flash(fmt(t.toast.wpm, { n: this.cfg.wpm }));
  }

  // ---- position (§5) --------------------------------------------------------------------

  persist(): void {
    this.lastSave = performance.now();
    const key = this.host.key;
    if (!key || readingUi.ended || this.tokBefore[this.seg]! <= 0) return;
    void positions.save(key, { anchor: anchorFor(this.plan, this.seg), mode: 'paced', wpm: this.cfg.wpm, at: Date.now() });
  }

  /** The "Continuar de onde parou" answer: Enter continues, Esc starts over. */
  answer(cont: boolean): void {
    readingUi.resumeAgo = null;
    this.goSeg(cont ? this.resumeSeg : 0, true);
  }

  // ---- keys --------------------------------------------------------------------------------

  onKey = (e: KeyboardEvent): boolean => {
    if (this.closed) return false;
    // a focused pill button keeps its native Enter / Space
    if ((e.key === ' ' || e.key === 'Enter') && (e.target as HTMLElement | null)?.closest?.('.reading-pill')) return false;
    if (readingUi.resumeAgo) {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.answer(true);
        return true;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        this.answer(false);
        return true;
      }
    }
    const k = this.keymap.feed(e);
    if (!k) return false;
    e.preventDefault();
    if (k.command === 'pending') return true;
    this.run1(k);
    return true;
  };

  private run1(k: ReadingCommand): void {
    if (readingUi.resumeAgo && k.command !== 'reading.exit') return;
    switch (k.command) {
      case 'reading.toggle':
        return this.toggle();
      case 'reading.exit':
        return this.exit();
      case 'reading.sentence':
        // j/k move by line in Paced; h/l by sentence
        return this.moveSentence(k.args.n);
      case 'reading.section':
        return this.moveSection(k.args.n);
      case 'reading.paragraph':
        return this.moveParagraph(k.args.n);
      case 'reading.wpm':
        return this.setWpm(this.cfg.wpm + k.args.d);
      case 'reading.mode':
        if (k.args.mode !== 'paced') this.host.flash(t.toast.pacedOnly);
        return;
      case 'reading.tts.toggle':
        return this.host.flash(t.toast.voiceSoon);
      case 'reading.bionic.toggle':
        return this.host.flash(t.toast.bionicSoon);
      case 'reading.ramp.toggle': {
        const on = !(S('ramp') === true);
        setSetting('appearance.reading.ramp', on);
        this.reconfigure();
        this.host.flash(on ? t.toast.rampOn : t.toast.rampOff);
        return;
      }
      case 'reading.seek':
        return this.moveTo(k.args.to === 'start' ? 0 : this.lastTokenSeg());
      case 'reading.open': {
        const s = this.plan.segs[this.seg];
        const link = s && s.seg === 'token' ? s.link : undefined;
        if (!link) return this.host.flash(t.toast.noLink);
        this.exit();
        return this.host.follow(link);
      }
      case 'reading.ai.summary':
        return this.host.flash(t.toast.aiOff);
      case 'help.open':
        this.pause();
        return this.host.help();
      case 'hints.start':
        this.pause();
        return this.host.hints();
    }
  }

  /** `j`/`k` are lines in Paced, wired through the same command. */
  key(e: KeyboardEvent): boolean {
    if ((e.key === 'j' || e.key === 'k' || e.key === 'ArrowDown' || e.key === 'ArrowUp') && !readingUi.resumeAgo && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      this.moveLine(e.key === 'j' || e.key === 'ArrowDown' ? 1 : -1);
      return true;
    }
    return this.onKey(e);
  }

  private lastTokenSeg(): number {
    for (let i = this.plan.segs.length - 1; i >= 0; i--) {
      const s = this.plan.segs[i]!;
      if (s.seg === 'token' && s.kind !== 'marker') return i;
    }
    return 0;
  }

  // ---- lifecycle -------------------------------------------------------------------------

  private onVisibility = (): void => {
    if (document.hidden) this.pause();
  };
  private onPageHide = (): void => this.persist();

  mount(): void {
    const cs = getComputedStyle(this.sc);
    if (cs.position === 'static') {
      this.scPos = this.sc.style.position;
      this.sc.style.position = 'relative';
    }
    this.sc.appendChild(this.pacer);
    document.addEventListener('visibilitychange', this.onVisibility);
    window.addEventListener('pagehide', this.onPageHide);
    // layout changes move every line: re-place the pacer on the same token
    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver(() => {
        if (this.relocate !== null) return;
        this.relocate = requestAnimationFrame(() => {
          this.relocate = null;
          if (this.closed) return;
          this.maps.clear();
          const st = this.steps[this.idx];
          if (st) this.place(this.locateStep(st), 0);
        });
      });
      this.ro.observe(this.body);
    }
    // the note changed underneath (a remote edit): re-plan, keep the place (§3.7)
    if (typeof MutationObserver !== 'undefined') {
      this.mo = new MutationObserver(() => {
        if (this.replanTimer) clearTimeout(this.replanTimer);
        this.replanTimer = setTimeout(() => {
          if (this.closed) return;
          const anchor: Anchor = anchorFor(this.plan, this.seg);
          this.replan();
          if (this.plan.tokens === 0) return this.exit();
          this.buildSteps(resolve(this.plan, anchor).seg);
          this.show();
        }, 300);
      });
      this.mo.observe(this.body, { childList: true });
    }
    viewLegend.set(this.legendOwner, {
      mode: t.mode,
      items: [
        { keys: t.legend.space, label: t.legend.pause },
        { keys: 'h/l', label: t.legend.sentence },
        { keys: '+/-', label: t.legend.wpm },
        { keys: 's', label: t.legend.voice },
        { keys: 'esc', label: t.legend.exit },
      ],
    });
    reading.key = (e) => this.key(e);
    reading.toggle = () => this.toggle();
    reading.exit = () => this.exit();
    reading.pause = () => this.pause();
    reading.wpm = (n) => this.setWpm(n);
  }

  exit(): void {
    if (this.closed) return;
    this.persist();
    this.closed = true;
    this.clear();
    if (this.replanTimer) clearTimeout(this.replanTimer);
    if (this.relocate !== null) cancelAnimationFrame(this.relocate);
    this.ro?.disconnect();
    this.mo?.disconnect();
    document.removeEventListener('visibilitychange', this.onVisibility);
    window.removeEventListener('pagehide', this.onPageHide);
    this.pacer.remove();
    if (this.scPos !== null) this.sc.style.position = this.scPos;
    viewLegend.drop(this.legendOwner);
    resetReadingUi();
    current = null;
    this.sc.focus?.({ preventScroll: true });
  }

  /** Where to begin: the saved position, or the top. */
  async begin(): Promise<void> {
    this.replan();
    if (this.plan.tokens === 0) {
      current = null;
      this.host.flash(t.toast.empty);
      return;
    }
    let seg = 0;
    const key = this.host.key;
    const pos = key ? await positions.load(key) : null;
    if (this.closed) return;
    if (pos) {
      const r = resolve(this.plan, pos.anchor);
      if (r.seg > 0 && r.seg < this.plan.segs.length) seg = r.seg;
      if (seg > 0) {
        this.resumeSeg = seg;
        if (S('confirm-resume') !== false) readingUi.resumeAgo = fmt(t.continue, { ago: relTime(new Date(pos.at).toISOString()) });
      }
    }
    this.buildSteps(readingUi.resumeAgo ? 0 : seg);
    readingUi.wpm = this.cfg.wpm;
    readingUi.active = true;
    this.mount();
    if (readingUi.resumeAgo) {
      // asked, not assumed: the pacer waits at the top for Enter or Esc
      this.pacer.toggleAttribute('data-paused', true);
      this.show();
      return;
    }
    this.run(LEAD_IN_MS);
  }
}

let current: Session | null = null;

/** Opens Paced reading on the note body of `host`. */
export async function start(host: ReadingHost): Promise<void> {
  if (current) return;
  const body = host.body();
  const sc = host.scroller();
  if (!body || !sc || !body.querySelector(':scope > .md-b')) return host.flash(t.toast.noText, 'warn');
  current = new Session(host, body, sc);
  await current.begin();
}
