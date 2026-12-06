// lumi-reading/1: the pure reading model (docs/SPEC-LEITURA.md §3), a port
// of the reference `go/reading` in lumi-spec. A tokenizer and timer over the
// LFM render tree: no clock, no DOM, no locale lookups. Same input, same
// output as Go and Swift; held to spec/vectors/reading (model.vectors.test.ts).
// Lazy chunk only: never import this from the entry chunk.

// ---- input: the render tree (the subset the model reads) --------------------

export interface TreeNode {
  t: string;
  v?: string;
  c?: TreeNode[];
  level?: number;
  lang?: string;
  text?: string;
  kind?: string;
  fold?: string;
  title?: TreeNode[];
  ordered?: boolean;
  tight?: boolean;
  start?: number;
  items?: TreeNode[] | { n: number; c: TreeNode[] }[];
  checked?: boolean;
  head?: TreeNode[][];
  rows?: TreeNode[][][];
  href?: string;
  target?: string;
  heading?: string;
  alias?: string;
  embed?: boolean;
  alt?: string;
}

export interface Doc {
  t?: string;
  frontmatter?: string | null;
  c: TreeNode[];
}

/** The user-tunable part (§3.3, §3.4, §4); everything else is a constant. */
export interface Config {
  wpm: number;
  chunk: number;
  pauseScale: number;
  ramp: boolean;
  /** 0 = wpm * 1.5 */
  rampMax: number;
  code: 'skip' | 'unit' | 'read';
  table: 'skip' | 'unit' | 'read';
  footnotes: boolean;
  /** `pt*` picks the Portuguese abbreviations, anything else the English ones. */
  lang: string;
}

export const DEFAULT_CONFIG: Config = { wpm: 250, chunk: 1, pauseScale: 1, ramp: false, rampMax: 0, code: 'unit', table: 'unit', footnotes: false, lang: '' };

const clampInt = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, Math.trunc(v)));

function norm(c: Config): Config {
  return { ...c, wpm: clampInt(c.wpm, 60, 900), chunk: clampInt(c.chunk, 1, 4), pauseScale: Math.max(0, Math.min(2, c.pauseScale)), code: c.code || 'unit', table: c.table || 'unit' };
}

// ---- output -------------------------------------------------------------------

export interface Link {
  href?: string;
  wiki?: string;
  heading?: string;
}

export type Pause = 'none' | 'clause' | 'sentence' | 'soft' | 'paragraph';
export type Kind = 'word' | 'number' | 'punct' | 'code' | 'math' | 'marker';

export interface TokenSeg {
  seg: 'token';
  path: number[];
  hash: string;
  text: string;
  start: number;
  end: number;
  kind: Kind;
  pause: Pause;
  orp: number;
  delay: number;
  link?: Link;
}
export interface HoldSeg {
  seg: 'hold';
  path: number[];
  hash: string;
  ms: number;
  at: 'before' | 'after';
}
export interface UnitSeg {
  seg: 'unit';
  path: number[];
  hash: string;
  unit: 'code' | 'table' | 'math' | 'image' | 'video' | 'audio' | 'pdf';
  ms: number;
  lang?: string;
  lines?: number;
  rows?: number;
  cols?: number;
  alt?: string;
}
export type Seg = TokenSeg | HoldSeg | UnitSeg;

/** A reading block that produced segments: [first, end) in `Plan.segs`. */
export interface Block {
  path: number[];
  hash: string;
  /** UTF-16 length of the block's plain text. */
  len: number;
  first: number;
  end: number;
}

export interface Plan {
  segs: Seg[];
  blocks: Block[];
  /** Reading tokens (markers excluded). */
  tokens: number;
}

// ---- constants (§3) --------------------------------------------------------------

const PAUSE_P: Record<Pause, number> = { none: 1.0, clause: 1.5, sentence: 2.2, soft: 2.4, paragraph: 3.0 };
const PAUSE_RANK: Record<Pause, number> = { none: 0, clause: 1, sentence: 2, soft: 3, paragraph: 4 };
const CHUNK_SCALE = [0, 1, 0.85, 0.7225, 0.614125];
const HOLD_UNIT = 600;
const HOLD_TITLE = 300;
const RAMP_TOKENS = 120;
const MAX_WPM = 900;

const LEAD_SET = '"\'([{¿¡«“‘„‹•◦▪「『（【《〈';
const CLOSE_SET = '"\')]}»”’›」』）】》〉';
const CLAUSE_SET = ',;:–—，、；：';
const SENTENCE_SET = '.!?…。！？';

const ABBR_EN = new Set(['mr', 'mrs', 'ms', 'dr', 'prof', 'sr', 'jr', 'st', 'vs', 'etc', 'e.g', 'i.e', 'cf', 'fig', 'no']);
const ABBR_PT = new Set(['sr', 'sra', 'srs', 'srta', 'dr', 'dra', 'prof', 'profa', 'etc', 'p.ex', 'ex', 'av', 'pág', 'págs', 'cap', 'fig', 'tel', 'apt', 'ltda', 'nº']);

const maxPause = (a: Pause, b: Pause): Pause => (PAUSE_RANK[b] > PAUSE_RANK[a] ? b : a);

// ---- graphemes (rule G, simplified UAX 29; §3.1) --------------------------------------

const RE_EXTEND = /^[\p{Mn}\p{Mc}\p{Me}]$/u;
const RE_WS = /^\p{White_Space}$/u;
const RE_CJK = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]$/u;
const RE_PS = /^[\p{P}\p{S}]$/u;
const RE_ND = /^\p{Nd}$/u;
const RE_LU = /^\p{Lu}$/u;

const isRI = (r: number): boolean => r >= 0x1f1e6 && r <= 0x1f1ff;
const extend = (r: number): boolean =>
  RE_EXTEND.test(String.fromCodePoint(r)) || r === 0x200c || r === 0x200d || (r >= 0x1f3fb && r <= 0x1f3ff) || (r >= 0xe0020 && r <= 0xe007f);
const isCJK = (r: number): boolean => RE_CJK.test(String.fromCodePoint(r));
const isSpace = (r: number): boolean => r !== 0xa0 && r !== 0x2007 && r !== 0x202f && RE_WS.test(String.fromCodePoint(r));

const cps = (s: string): number[] => Array.from(s, (c) => c.codePointAt(0)!);
const str = (rs: readonly number[]): string => String.fromCodePoint(...rs);

/** Grapheme clusters of `s` (cluster boundaries as code point ranges). */
function graphemeRanges(rs: readonly number[]): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < rs.length; ) {
    let j = i + 1;
    if (rs[i] === 13 && j < rs.length && rs[j] === 10) j++;
    else if (isRI(rs[i]!) && j < rs.length && isRI(rs[j]!)) j++;
    else if (rs[i] !== 10 && rs[i] !== 13) {
      while (j < rs.length) {
        const r = rs[j]!;
        if (r === 0x200d && j + 1 < rs.length) {
          j += 2;
          continue;
        }
        if (extend(r)) {
          j++;
          continue;
        }
        break;
      }
    }
    out.push([i, j]);
    i = j;
  }
  return out;
}

/** Grapheme clusters of `s`. */
export function graphemes(s: string): string[] {
  const rs = cps(s);
  return graphemeRanges(rs).map(([a, b]) => str(rs.slice(a, b)));
}

const gclass = (g: string): 1 | 2 | 3 => {
  const r = g.codePointAt(0)!;
  if (isCJK(r)) return 1;
  if (RE_PS.test(String.fromCodePoint(r))) return 2;
  return 3;
};

/** 32-bit FNV-1a of the UTF-8 bytes as 8 lower-case hex digits (§3.7). */
export function hash(s: string): string {
  let h = 2166136261;
  for (const b of new TextEncoder().encode(s)) {
    h ^= b;
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

// ---- ORP (§3.2) -----------------------------------------------------------------------

function stripLead(gs: readonly string[]): number {
  let n = 0;
  while (n < gs.length && LEAD_SET.includes(gs[n]!)) n++;
  return n === gs.length ? 0 : n;
}

function orpTable(n: number): number {
  if (n <= 1) return 0;
  if (n <= 5) return 1;
  if (n <= 9) return 2;
  if (n <= 13) return 3;
  return 4;
}

/** 0-based grapheme index of the optimal recognition point of `text`. */
export function orp(text: string): number {
  const gs = graphemes(text);
  const lead = stripLead(gs);
  return lead + orpTable(gs.length - lead);
}

// ---- delay (§3.3, §3.4) -----------------------------------------------------------------

const round = (x: number): number => Math.floor(x + 0.5);

/** Delay in ms of one token at `wpm` (already ramped). */
export function tokenDelay(text: string, kind: Kind, pause: Pause, wpm: number, pauseScale: number): number {
  if (kind === 'marker') return 0;
  const gs = graphemes(text);
  const n = gs.length - stripLead(gs);
  let l: number;
  if (kind === 'number') l = 1.3;
  else if (kind === 'code' || kind === 'math') l = 1.8;
  else l = Math.min(1.6, 1 + 0.04 * Math.max(0, n - 6));
  const ps = 1 + (PAUSE_P[pause] - 1) * pauseScale;
  return round(((60000 / wpm) * l) * ps);
}

/** A fixed hold scaled by pause-scale. */
export const holdMS = (ms: number, pauseScale: number): number => round(ms * pauseScale);

/** The ramped wpm of the token at position `i` since the last resume. */
export function effectiveWPM(cfg: Config, i: number): number {
  const c = norm(cfg);
  const w0 = c.wpm;
  if (!c.ramp) return w0;
  let mx = Math.min(MAX_WPM, w0 * 1.5);
  if (c.rampMax > 0) mx = Math.min(MAX_WPM, c.rampMax);
  mx = Math.max(mx, w0);
  return w0 + (mx - w0) * Math.min(1, i / RAMP_TOKENS);
}

// ---- tokenizer -----------------------------------------------------------------------------

interface Cell {
  r: number;
  /** 0 none, 'c' code, 'm' math */
  atom: 0 | 'c' | 'm';
  /** whitespace inside does not split (inline atoms) */
  nosplit: boolean;
  /** index + 1 into the builder's links */
  link: number;
}

const cell = (r: number, atom: Cell['atom'] = 0, nosplit = false, link = 0): Cell => ({ r, atom, nosplit, link });

const path1 = (p: number[], i: number): number[] => [...p, i];
const samePath = (a: readonly number[], b: readonly number[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

function pathLess(a: readonly number[], b: readonly number[]): boolean {
  for (let i = 0; i < a.length && i < b.length; i++) if (a[i] !== b[i]) return a[i]! < b[i]!;
  return a.length < b.length;
}

class Builder {
  segs: Seg[] = [];
  blocks: Block[] = [];
  links: Link[] = [];
  tokens = 0;
  abbr: Set<string>;
  constructor(readonly cfg: Config) {
    this.abbr = cfg.lang.toLowerCase().startsWith('pt') ? ABBR_PT : ABBR_EN;
  }

  blocksOf(nodes: readonly TreeNode[], path: number[], end: Pause): void {
    nodes.forEach((n, i) => {
      const p = path1(path, i);
      switch (n.t) {
        case 'para':
          this.textBlock(this.inlines(n.c ?? [], 0), p, end, null);
          break;
        case 'heading':
          this.textBlock(this.inlines(n.c ?? [], 0), p, 'none', (n.level ?? 0) >= 3 ? [400, 200] : [700, 400]);
          break;
        case 'code':
          this.code(n, p);
          break;
        case 'quote':
          this.blocksOf(n.c ?? [], p, 'paragraph');
          break;
        case 'callout':
          this.textBlock(this.inlines(n.title ?? [], 0), path1(p, -1), 'none', [0, HOLD_TITLE]);
          if (n.fold !== 'closed') this.blocksOf(n.c ?? [], p, 'paragraph');
          break;
        case 'list':
          this.list(n, p);
          break;
        case 'table':
          this.table(n, p);
          break;
        case 'embed':
          this.embed(n, p);
          break;
        case 'footnotes':
          if (this.cfg.footnotes) {
            ((n.items ?? []) as { n: number; c: TreeNode[] }[]).forEach((it, j) => {
              const ip = path1(p, j);
              this.marker(`${it.n}.`, ip);
              this.textBlock(this.inlines(it.c ?? [], 0), ip, 'paragraph', null);
            });
          }
          break;
      }
    });
  }

  marker(text: string, path: number[]): void {
    this.segs.push({ seg: 'token', text, start: 0, end: 0, kind: 'marker', pause: 'none', path, hash: hash(''), orp: 0, delay: 0 });
  }

  list(n: TreeNode, p: number[]): void {
    const items = (n.items ?? []) as TreeNode[];
    const start = n.start ?? 1;
    const end: Pause = n.tight ? 'soft' : 'paragraph';
    items.forEach((it, j) => {
      const ip = path1(p, j);
      let m = '•';
      if (it.checked === true) m = '☑';
      else if (it.checked === false) m = '☐';
      else if (n.ordered) m = `${start + j}.`;
      this.marker(m, ip);
      this.blocksOf(it.c ?? [], ip, end);
    });
  }

  embed(n: TreeNode, p: number[]): void {
    let unit: UnitSeg['unit'];
    switch (n.kind) {
      case 'note':
        this.blocksOf(n.c ?? [], p, 'paragraph');
        return;
      case 'image':
      case 'audio':
      case 'pdf':
        unit = n.kind;
        break;
      case 'video':
      case 'youtube':
      case 'vimeo':
        unit = 'video';
        break;
      default:
        return;
    }
    this.addUnit({ unit, alt: n.alt ?? '' }, p, n.alt ?? '');
  }

  addUnit(extra: Partial<UnitSeg> & { unit: UnitSeg['unit'] }, p: number[], plain: string): void {
    const h = hash(plain);
    const s: UnitSeg = { seg: 'unit', path: p, hash: h, ms: holdMS(HOLD_UNIT, this.cfg.pauseScale), ...extra };
    this.blocks.push({ path: p, hash: h, len: plain.length, first: this.segs.length, end: this.segs.length + 1 });
    this.segs.push(s);
  }

  code(n: TreeNode, p: number[]): void {
    if (n.lang === 'math') return this.addUnit({ unit: 'math' }, p, n.text ?? '');
    const text = n.text ?? '';
    if (this.cfg.code === 'unit') {
      const lines = text === '' ? 0 : text.replace(/\n$/, '').split('\n').length;
      this.addUnit({ unit: 'code', lang: n.lang ?? '', lines }, p, text);
    } else if (this.cfg.code === 'read') {
      this.textBlock(cps(text).map((r) => cell(r, 'c')), p, 'paragraph', [HOLD_UNIT, 0]);
    }
  }

  table(n: TreeNode, p: number[]): void {
    const plain = (): Cell[] => {
      const cs: Cell[] = [];
      const row = (cells: TreeNode[][]): void =>
        cells.forEach((c, k) => {
          if (k > 0) cs.push(cell(9));
          cs.push(...this.inlines(c, 0));
        });
      row(n.head ?? []);
      for (const r of n.rows ?? []) {
        cs.push(cell(10));
        row(r);
      }
      return cs;
    };
    if (this.cfg.table === 'unit') {
      const text = str(plain().map((c) => c.r));
      this.addUnit({ unit: 'table', rows: (n.rows ?? []).length + 1, cols: (n.head ?? []).length }, p, text);
    } else if (this.cfg.table === 'read') {
      this.textBlock(plain(), p, 'paragraph', [HOLD_UNIT, 0]);
    }
  }

  /** Flattens inline nodes to cells (display text, §3.1). `link` is the
   *  current link index + 1 (0 = none). */
  inlines(nodes: readonly TreeNode[], link: number): Cell[] {
    const out: Cell[] = [];
    const add = (s: string, atom: Cell['atom'], nosplit: boolean, l: number): void => {
      for (const r of cps(s)) out.push(cell(r, atom, nosplit, l));
    };
    for (const n of nodes) {
      switch (n.t) {
        case 'text':
        case 'kbd':
        case 'tag':
          add(n.v ?? '', 0, false, link);
          break;
        case 'br':
          add('\n', 0, false, link);
          break;
        case 'em':
        case 'strong':
        case 'del':
        case 'mark':
          out.push(...this.inlines(n.c ?? [], link));
          break;
        case 'codespan':
          add(n.v ?? '', 'c', true, link);
          break;
        case 'math':
          add(n.v ?? '', 'm', true, link);
          break;
        case 'img':
          add(n.alt ?? '', 0, false, link);
          break;
        case 'link':
          this.links.push(n.href ? { href: n.href } : {});
          out.push(...this.inlines(n.c ?? [], this.links.length));
          break;
        case 'wikilink': {
          if (n.embed) break;
          const disp = n.alias || n.target || n.heading || '';
          const l: Link = {};
          if (n.target) l.wiki = n.target;
          if (n.heading) l.heading = n.heading;
          this.links.push(l);
          add(disp, 0, false, this.links.length);
          break;
        }
      }
    }
    return out;
  }

  textBlock(cs: Cell[], path: number[], end: Pause, holds: [number, number] | null): void {
    const plain = str(cs.map((c) => c.r));
    const h = hash(plain);
    const first = this.segs.length;
    const toks = this.tokenize(cs, path, h, end);
    if (toks.length === 0) return;
    const hold = (ms: number, at: 'before' | 'after'): void => {
      const v = holdMS(ms, this.cfg.pauseScale);
      if (v > 0) this.segs.push({ seg: 'hold', ms: v, at, path, hash: h });
    };
    if (holds) hold(holds[0], 'before');
    this.segs.push(...toks);
    if (holds) hold(holds[1], 'after');
    this.tokens += toks.length;
    this.blocks.push({ path, hash: h, len: plain.length, first, end: this.segs.length });
  }

  tokenize(cs: Cell[], path: number[], h: string, end: Pause): TokenSeg[] {
    const off: number[] = [0];
    cs.forEach((c, i) => off.push(off[i]! + (c.r >= 0x10000 ? 2 : 1)));
    const words: [number, number][] = [];
    for (let i = 0; i < cs.length; ) {
      if (isSpace(cs[i]!.r) && !cs[i]!.nosplit) {
        i++;
        continue;
      }
      const s = i;
      while (i < cs.length && !(isSpace(cs[i]!.r) && !cs[i]!.nosplit)) i++;
      words.push([s, i]);
    }
    const out: TokenSeg[] = [];
    words.forEach((w, wi) => {
      const nextStart = wi + 1 < words.length ? words[wi + 1]![0] : cs.length;
      let nl = false;
      for (let k = w[1]; k < nextStart; k++) if (cs[k]!.r === 10) nl = true;
      const pieces = this.split(cs, w[0], w[1]);
      pieces.forEach((pc, pi) => {
        const slice = cs.slice(pc[0], pc[1]);
        const text = str(slice.map((c) => c.r));
        const kind = kindOf(text, slice);
        let pause: Pause = 'none';
        if (cs[pc[1] - 1]!.atom === 0) pause = this.punctClass(text);
        if (pi === pieces.length - 1 && nl) pause = maxPause(pause, 'soft');
        const t: TokenSeg = { seg: 'token', text, start: off[pc[0]]!, end: off[pc[1]]!, kind, pause, path, hash: h, orp: 0, delay: 0 };
        const lc = slice.find((c) => c.link > 0);
        if (lc) t.link = { ...this.links[lc.link - 1]! };
        out.push(t);
      });
    });
    if (out.length > 0) {
      const last = out[out.length - 1]!;
      last.pause = maxPause(last.pause, end);
    }
    for (const t of out) {
      t.orp = orp(t.text);
      t.delay = tokenDelay(t.text, t.kind, t.pause, this.cfg.wpm, this.cfg.pauseScale);
    }
    return out;
  }

  /** Cuts one whitespace-delimited word [s,e) into tokens (§3.1). */
  split(cs: Cell[], s: number, e: number): [number, number][] {
    const word = cs.slice(s, e);
    const gs: [number, number][] = graphemeRanges(word.map((c) => c.r)).map(([a, b]) => [s + a, s + b]);
    const atom = word.some((c) => c.atom !== 0);
    const cjk = word.some((c) => isCJK(c.r));
    if (atom) return [[s, e]];
    if (cjk) {
      const out: [number, number][] = [];
      let cur: [number, number] = [-1, -1];
      let hasCJK = false;
      let hasOther = false;
      const flush = (): void => {
        if (cur[0] >= 0) out.push(cur);
        cur = [-1, -1];
        hasCJK = false;
        hasOther = false;
      };
      for (const x of gs) {
        const gr = str(cs.slice(x[0], x[1]).map((c) => c.r));
        switch (gclass(gr)) {
          case 1:
            if (hasCJK || hasOther) flush();
            hasCJK = true;
            break;
          case 3:
            if (hasCJK) flush();
            hasOther = true;
            break;
          case 2:
            if ((hasCJK || hasOther) && LEAD_SET.includes(gr)) flush();
            break;
        }
        if (cur[0] < 0) cur[0] = x[0];
        cur[1] = x[1];
      }
      flush();
      return out;
    }
    if (gs.length > 14) {
      const out: [number, number][] = [];
      let st = s;
      gs.forEach((x, k) => {
        if (cs[x[0]]!.r === 45 && x[1] - x[0] === 1 && k < gs.length - 1) {
          out.push([st, x[1]]);
          st = x[1];
        }
      });
      out.push([st, e]);
      return out;
    }
    return [[s, e]];
  }

  /** The pause class of the last grapheme of `text`, ignoring closing quotes
   *  and brackets, with abbreviations downgraded (§3.3). */
  punctClass(text: string): Pause {
    const gs = graphemes(text);
    let k = gs.length;
    while (k > 0 && CLOSE_SET.includes(gs[k - 1]!)) k--;
    if (k === 0) return 'none';
    const m = gs[k - 1]!;
    if (CLAUSE_SET.includes(m)) return 'clause';
    if (SENTENCE_SET.includes(m)) {
      if (m === '.' && this.isAbbr(gs.slice(0, k - 1))) return 'none';
      return 'sentence';
    }
    return 'none';
  }

  isAbbr(gs: string[]): boolean {
    const core = gs.slice(stripLead(gs));
    if (core.length === 0) return false;
    if (core.length === 1) return RE_LU.test(String.fromCodePoint(core[0]!.codePointAt(0)!));
    return this.abbr.has(core.join('').toLowerCase());
  }
}

function kindOf(text: string, slice: readonly Cell[]): Kind {
  if (slice.some((c) => c.atom === 'm')) return 'math';
  if (slice.some((c) => c.atom === 'c')) return 'code';
  const rs = cps(text);
  const isP = (r: number): boolean => RE_PS.test(String.fromCodePoint(r));
  let a = 0;
  let z = rs.length;
  while (a < z && isP(rs[a]!)) a++;
  while (z > a && isP(rs[z - 1]!)) z--;
  if (a === z) return 'punct';
  let digit = false;
  for (const r of rs.slice(a, z)) {
    if (RE_ND.test(String.fromCodePoint(r))) digit = true;
    else if (!'.,:/%-+'.includes(String.fromCodePoint(r))) return 'word';
  }
  return digit ? 'number' : 'word';
}

/** Walks the tree and returns the plan. */
export function build(doc: Doc, config: Config): Plan {
  const b = new Builder(norm(config));
  b.blocksOf(doc.c ?? [], [], 'paragraph');
  return { segs: b.segs, blocks: b.blocks, tokens: b.tokens };
}

// ---- timeline, progress, time left (§3.2, §3.5) ---------------------------------------------

export interface Step {
  kind: 'chunk' | 'hold' | 'unit' | 'marker';
  /** first segment */
  from: number;
  /** one past the last segment */
  to: number;
  /** chunk: segment index of the token carrying the ORP; else -1 */
  orp: number;
  ms: number;
}

/** Plans the steps from segment `from` on. `rampIdx` is the number of
 *  tokens already read since the last resume or a seek over 10 s. */
export function timeline(p: Plan, config: Config, from: number, rampIdx: number): Step[] {
  const cfg = norm(config);
  const out: Step[] = [];
  let r = rampIdx;
  for (let i = from; i < p.segs.length; ) {
    const s = p.segs[i]!;
    if (s.seg === 'hold' || s.seg === 'unit') {
      out.push({ kind: s.seg, from: i, to: i + 1, orp: -1, ms: s.ms });
      i++;
    } else if (s.kind === 'marker') {
      out.push({ kind: 'marker', from: i, to: i + 1, orp: -1, ms: 0 });
      i++;
    } else {
      let j = i;
      let sum = 0;
      let best = i;
      let bestN = -1;
      while (j < p.segs.length && j - i < cfg.chunk) {
        const t = p.segs[j]!;
        if (t.seg !== 'token' || t.kind === 'marker' || !samePath(t.path, s.path)) break;
        const atom = t.kind === 'code' || t.kind === 'math';
        if (j > i && (atom || PAUSE_RANK[(p.segs[j - 1] as TokenSeg).pause] >= 1)) break;
        sum += tokenDelay(t.text, t.kind, t.pause, effectiveWPM(cfg, r), cfg.pauseScale);
        r++;
        const n = graphemes(t.text).length;
        if (n > bestN) {
          bestN = n;
          best = j;
        }
        j++;
        if (atom) break;
      }
      out.push({ kind: 'chunk', from: i, to: j, orp: best, ms: round(sum * CHUNK_SCALE[j - i]!) });
      i = j;
    }
  }
  return out;
}

/** (reading tokens read before segment `seg`, total reading tokens). */
export function progress(p: Plan, seg: number): [number, number] {
  let read = 0;
  for (let i = 0; i < seg && i < p.segs.length; i++) {
    const s = p.segs[i]!;
    if (s.seg === 'token' && s.kind !== 'marker') read++;
  }
  return [read, p.tokens];
}

/** The summed remaining ms of `steps` and the shown value in seconds:
 *  rounded up to 10 s under 10 minutes, to whole minutes above. */
export function timeLeftOf(ms: number): number {
  const step = ms >= 600000 ? 60000 : 10000;
  return (Math.floor((ms + step - 1) / step) * step) / 1000;
}

export function timeLeft(p: Plan, cfg: Config, from: number, rampIdx: number): { ms: number; shownS: number } {
  const ms = timeline(p, cfg, from, rampIdx).reduce((a, s) => a + s.ms, 0);
  return { ms, shownS: timeLeftOf(ms) };
}

// ---- resume (§3.7) ----------------------------------------------------------------------------

export interface Anchor {
  path: number[];
  hash: string;
  offset: number;
}

/** The anchor of segment `seg`. */
export function anchorFor(p: Plan, seg: number): Anchor {
  const s = p.segs[seg]!;
  return { path: s.path, hash: s.hash, offset: s.seg === 'token' && s.kind !== 'marker' ? s.start : 0 };
}

function land(p: Plan, b: Block, offset: number): number {
  if (offset <= 0) return b.first;
  for (let i = b.first; i < b.end; i++) {
    const s = p.segs[i]!;
    if (s.seg === 'token' && s.start >= offset) return i;
  }
  return b.end;
}

/** Maps an anchor to a segment index of `p` and says which of the five
 *  steps of §3.7 matched. */
export function resolve(p: Plan, a: Anchor): { step: 1 | 2 | 3 | 4 | 5; seg: number } {
  for (const b of p.blocks) if (samePath(b.path, a.path) && b.hash === a.hash) return { step: 1, seg: land(p, b, a.offset) };
  for (const b of p.blocks) if (b.hash === a.hash) return { step: 2, seg: land(p, b, a.offset) };
  for (const b of p.blocks) if (samePath(b.path, a.path)) return { step: 3, seg: land(p, b, Math.min(a.offset, b.len)) };
  let prev = -1;
  p.blocks.forEach((b, i) => {
    if (pathLess(b.path, a.path)) prev = i;
  });
  if (prev >= 0) return { step: 4, seg: p.blocks[prev]!.first };
  return { step: 5, seg: 0 };
}
