// Frontmatter references as book-relative paths (owner decision
// 2026-12-08, "Option A"; SPEC-PROJECTS-V2 §3.4, SPEC-OPS §7.8), port of
// go/ops refpaths.go. lumi never writes a wikilink into frontmatter: a
// reference key holds the target's full book-relative path with `.md`,
// double-quoted. Readers keep accepting the legacy wikilink and
// markdown-link forms, a path and a bare name. Here: links.convert
// {part: frontmatter} (the migration, with dry_run), the reference
// rewrites of note.move, and the model-2 alias a moved project keeps.

import { ErrInvalidArgs, ErrNotFound, ErrWrongKind, argBool, argStr, argsObj, errf, goCompare, isRecord, trimSpace, splitLinesK, type PlanCtx } from './core.ts';
import { diffRange, type Edit } from './edits.ts';
import { findFrontmatter, fmKeys, planMetaInline, reTopKey, withMeta, yamlString, type MetaPatch } from './meta.ts';
import { LinkIndex, linkStem, planLinksConvert, planNoteMove } from './links.ts';
import { kindOfPath, noteCtx, noteMeta, type MultiPlanner } from './multi.ts';
import { reRefMD, reRefWiki, stringList } from './projects.ts';
import { isPathRef, loadBook, RefAmbiguous } from './projects2.ts';
import { model2 } from './projects2-parse.ts';
import { Patch } from './patch.ts';
import { foldStatus } from '@lumi/lfm/status';
import type { MultiIn, Plan, RawStep } from './plan.ts';

type Inp = Required<MultiIn>;
type Meta = Record<string, unknown>;

/** Each reference key and the `lumi:` kind it points at. */
export const REF_KEY_KIND: Record<string, string> = { projects: 'project', parent: 'issue', cycle: 'cycle', release: 'release', carried: 'cycle', epic: 'epic', milestone: 'milestone' };
/** The order reference keys are visited in: the model-2 keys, then v1's. */
export const REF_KEYS = ['projects', 'parent', 'cycle', 'release', 'carried', 'epic', 'milestone'];

const isMarkdownNote = (p: string) => p.toLowerCase().endsWith('.md');

/** Stage 1 of the §3.4 chain over ix: a markdown link (exact), a wikilink
 *  (shortest path) or a path (exact). null for a bare name or a miss. */
function refStage1(ix: LinkIndex, from: string, raw: string): { path: string; ambiguous: boolean } | null {
  raw = trimSpace(raw);
  if (raw === '') return null;
  let m = reRefMD.exec(raw);
  if (m) {
    const p = ix.resolveMarkdown(from, m[2]);
    return p == null ? null : { path: p, ambiguous: false };
  }
  if ((m = reRefWiki.exec(raw))) return ix.resolve(from, m[1]);
  if (isPathRef(raw)) return ix.resolvePath(raw);
  return null;
}

/** The written values of a reference key: a list's items or the scalar. */
function refValues(v: unknown): { vals: string[]; list: boolean } {
  if (typeof v === 'string') return trimSpace(v) === '' ? { vals: [], list: false } : { vals: [trimSpace(v)], list: false };
  if (Array.isArray(v)) return { vals: v.map((e) => (typeof e === 'string' ? trimSpace(e) : '')), list: true };
  return { vals: [], list: false };
}

interface RefChange {
  key: string;
  /** -1 = the scalar. */
  idx: number;
  from: string;
  to: string;
}

/** The scalar token of line from i: quoted, else plain up to ` #`. */
function yamlToken(line: string, i: number): [number, number] | null {
  while (i < line.length && (line[i] === ' ' || line[i] === '\t')) i++;
  if (i >= line.length) return null;
  if (line[i] === '"') {
    for (let j = i + 1; j < line.length; j++) {
      if (line[j] === '\\') {
        j++;
        continue;
      }
      if (line[j] === '"') return [i, j + 1];
    }
    return null;
  }
  if (line[i] === "'") {
    for (let j = i + 1; j < line.length; j++) {
      if (line[j] === "'") {
        if (j + 1 < line.length && line[j + 1] === "'") {
          j++;
          continue;
        }
        return [i, j + 1];
      }
    }
    return null;
  }
  let e = line.length;
  const k = line.indexOf(' #', i);
  if (k >= 0) e = k;
  while (e > i && (line[e - 1] === ' ' || line[e - 1] === '\t')) e--;
  return e > i ? [i, e] : null;
}

/** The value tokens of key in t's frontmatter (a scalar or each item of a
 *  block list); null when absent or another shape. */
function fmValueSpans(t: string, key: string): { spans: [number, number][]; list: boolean } | null {
  const b = findFrontmatter(t);
  if (!b.ok) return null;
  for (const k of fmKeys(t, b)) {
    if (k.key !== key) continue;
    const lines = splitLinesK(t.slice(0, k.end)).filter((l) => l.start >= k.start);
    if (!lines.length) return null;
    const first = lines[0];
    let c = first.s.indexOf(':');
    const m = reTopKey.exec(first.s);
    if (m) c = m[1].length;
    if (c < 0) return null;
    const rest = trimSpace(first.s.slice(c + 1));
    if (rest !== '') {
      if (rest.startsWith('[') || rest.startsWith('{')) return null;
      const tok = yamlToken(first.s, c + 1);
      if (!tok) return null;
      return { spans: [[first.start + tok[0], first.start + tok[1]]], list: false };
    }
    const spans: [number, number][] = [];
    let base = -1;
    for (const l of lines.slice(1)) {
      const s = trimSpace(l.s);
      if (s === '') continue;
      const ind = l.s.length - l.s.replace(/^[ \t]+/, '').length;
      if (base < 0) base = ind;
      if (ind !== base || !(s.startsWith('- ') || s === '-')) return null;
      const tok = yamlToken(l.s, l.s.indexOf('-') + 1);
      if (!tok) return null;
      spans.push([l.start + tok[0], l.start + tok[1]]);
    }
    return { spans, list: true };
  }
  return null;
}

/** Lowers value rewrites of one note: inline, one hunk per value; external,
 *  a meta patch of the changed keys with their full new values. */
function planRefChanges(text: string, inline: boolean, meta: Meta, chs: RefChange[]): { edits: Edit[]; meta: MetaPatch | null } {
  if (!chs.length) return { edits: [], meta: null };
  const byKey = new Map<string, RefChange[]>();
  for (const c of chs) byKey.set(c.key, [...(byKey.get(c.key) ?? []), c]);
  const newValue = (k: string): unknown => {
    const { vals, list } = refValues(meta[k]);
    if (!list) return byKey.get(k)![0].to;
    const src = meta[k];
    const out: unknown[] = Array.isArray(src) ? [...src] : [...vals];
    for (const c of byKey.get(k)!) if (c.idx >= 0 && c.idx < out.length) out[c.idx] = c.to;
    return out;
  };
  if (!inline) {
    const set: Meta = {};
    for (const k of byKey.keys()) set[k] = newValue(k);
    return { edits: [], meta: { set } };
  }
  const edits: Edit[] = [];
  const whole: Meta = {};
  for (const [k, cs] of byKey) {
    const sp = fmValueSpans(text, k);
    const { vals, list: mlist } = refValues(meta[k]);
    if (!sp || sp.list !== mlist || sp.spans.length !== vals.length) {
      whole[k] = newValue(k);
      continue;
    }
    for (const c of cs) {
      const i = sp.list ? c.idx : 0;
      if (i < 0 || i >= sp.spans.length) continue;
      const [a, z] = sp.spans[i];
      const e = diffRange(text.slice(a, z), yamlString(c.to), a);
      if (e) edits.push(e);
    }
  }
  if (Object.keys(whole).length) edits.push(...planMetaInline(text, { set: whole }));
  edits.sort((x, y) => x.from - y.from);
  return { edits, meta: null };
}

function refValueLine(text: string, key: string, idx: number): number {
  const sp = fmValueSpans(text, key);
  if (!sp) return 0;
  const i = sp.list ? idx : 0;
  if (i < 0 || i >= sp.spans.length) return 0;
  return text.slice(0, sp.spans[i][0]).split('\n').length;
}

/** The `lumi: <kind>` notes (templates excluded), sorted. */
function kindPaths(inp: Inp, ctx: PlanCtx, kind: string): string[] {
  const tf = ctx.templatesFolder();
  const out: string[] = [];
  for (const [p, n] of Object.entries(inp.notes)) {
    if (!p.endsWith('.md') || p === tf || p.startsWith(tf + '/')) continue;
    if (noteMeta(n, ctx).lumi === kind) out.push(p);
  }
  return out.sort(goCompare);
}

/** Keeps a note's frontmatter references pointing where they pointed
 *  across a move (SPEC-OPS §7.8). */
function moveRefRewrites(meta: Meta, oldPath: string, newPath: string, moved: string, mapPath: (p: string) => string, oldIx: (k: string) => LinkIndex, newIx: (k: string) => LinkIndex): RefChange[] {
  const out: RefChange[] = [];
  for (const k of REF_KEYS) {
    const { vals, list } = refValues(meta[k]);
    if (!vals.length) continue;
    const kind = REF_KEY_KIND[k];
    vals.forEach((raw, i) => {
      if (raw === '') return;
      const before = refStage1(oldIx(kind), oldPath, raw);
      if (!before || before.ambiguous || (oldPath !== moved && before.path !== moved)) return;
      const want = mapPath(before.path);
      const after = refStage1(newIx(kind), newPath, raw);
      if (after && !after.ambiguous && after.path === want) return;
      out.push({ key: k, idx: list ? i : -1, from: raw, to: want });
    });
  }
  return out;
}

/** A reference value links.convert {part: frontmatter} leaves as written. */
export interface RefSkip {
  note: string;
  line?: number;
  key: string;
  text: string;
  reason: 'missing' | 'ambiguous';
}

/** One planned rewrite (dry run). */
export interface RefConv {
  note: string;
  key: string;
  from: string;
  to: string;
}

/** links.convert {part: frontmatter}: every reference value that resolves
 *  to exactly one note and is not already the canonical path becomes that
 *  path; broken and ambiguous values are reported. Bodies untouched. */
function planRefConvert(inp: Inp, scope: string, note: string, dryRun: boolean, ctx: PlanCtx): { steps: RawStep[]; result: unknown } {
  let notes: string[];
  if (scope === 'note') {
    if (note === '') throw errf(ErrInvalidArgs, 'scope note needs note');
    if (!Object.prototype.hasOwnProperty.call(inp.notes, note)) throw errf(ErrNotFound, `note "${note}" not found`);
    if (!isMarkdownNote(note)) throw errf(ErrWrongKind, `${note} is not a markdown note`);
    notes = [note];
  } else if (scope === 'book') {
    if (note !== '') throw errf(ErrInvalidArgs, 'scope book takes no note');
    notes = Object.keys(inp.notes).filter(isMarkdownNote).sort(goCompare);
  } else throw errf(ErrInvalidArgs, 'scope must be note or book');
  const b = loadBook(inp, ctx);
  const keys = model2(ctx.projects) ? REF_KEYS.slice(0, 5) : REF_KEYS; // epic, milestone are v1's
  const steps: RawStep[] = [];
  let converted = 0;
  let changed = 0;
  const skipped: RefSkip[] = [];
  const changes: RefConv[] = [];
  for (const np of notes) {
    const n = inp.notes[np];
    const meta = noteMeta(n, ctx);
    const chs: RefChange[] = [];
    for (const k of keys) {
      const { vals, list } = refValues(meta[k]);
      vals.forEach((raw, i) => {
        if (raw === '') return;
        const idx = list ? i : -1;
        const res = b.resolve(REF_KEY_KIND[k], np, raw);
        if (!res.path) {
          const sk: RefSkip = { note: np, key: k, text: raw, reason: res.state === RefAmbiguous ? 'ambiguous' : 'missing' };
          if (ctx.inline()) {
            const line = refValueLine(n.text, k, idx);
            if (line) sk.line = line;
          }
          skipped.push(sk);
          return;
        }
        if (raw !== res.path) {
          chs.push({ key: k, idx, from: raw, to: res.path });
          changes.push({ note: np, key: k, from: raw, to: res.path });
        }
      });
    }
    if (!chs.length) continue;
    const { edits, meta: mp } = planRefChanges(n.text, ctx.inline(), meta, chs);
    const st: RawStep = { note: np, text: n.text, edits };
    if (mp) {
      st.meta = mp;
      st.cur = meta;
    }
    steps.push(st);
    converted += chs.length;
    changed++;
  }
  const result: Record<string, unknown> = { converted, skipped, notes_changed: changed };
  if (dryRun) result.changes = changes;
  return { steps, result };
}

/** links.convert with `part` (body | frontmatter) and `dry_run`. */
export const planLinksConvertParts: MultiPlanner = (inp, raw, ctx) => {
  const a = argsObj(raw, ['to', 'scope', 'note', 'targets', 'include_embeds', 'part', 'dry_run']);
  const part = argStr(a, 'part');
  const dryRun = argBool(a, 'dry_run');
  if (part === 'frontmatter') {
    const to = argStr(a, 'to');
    if (to !== '' && to !== 'markdown') throw errf(ErrInvalidArgs, 'part frontmatter converts to markdown only: lumi never writes a wikilink into frontmatter');
    if (a.targets != null || a.include_embeds === true) throw errf(ErrInvalidArgs, 'part frontmatter takes no targets or include_embeds');
    return planRefConvert(inp, argStr(a, 'scope'), argStr(a, 'note'), dryRun, ctx);
  }
  if (part !== '' && part !== 'body') throw errf(ErrInvalidArgs, 'part must be body or frontmatter');
  const rest: Record<string, unknown> = isRecord(raw) ? { ...raw } : {};
  delete rest.part;
  delete rest.dry_run;
  return planLinksConvert(inp, rest, ctx);
};

/** note.move plus the frontmatter reference rewrites (SPEC-PROJECTS-V2
 *  §3.4) and, on a model-2 book, the old stem kept as an alias of a moved
 *  project / cycle / release. */
export const planNoteMoveRefs: MultiPlanner = (inp, raw, ctx) => {
  const out = planNoteMove(inp, raw, ctx, kindOfPath);
  const res = out.result as { from: string; to: string; rewritten: { note: string; count: number }[] };
  const { from, to } = res;
  const mapPath = (p: string) => (p === from ? to : p);
  const cache = new Map<string, LinkIndex>();
  const kindIx = (kind: string, after: boolean): LinkIndex => {
    const key = (after ? '1' : '0') + kind;
    let ix = cache.get(key);
    if (!ix) {
      let ps = kindPaths(inp, ctx, kind);
      if (after) ps = ps.map(mapPath);
      cache.set(key, (ix = new LinkIndex(ps)));
    }
    return ix;
  };
  const byNote = new Map(out.steps.map((s) => [s.note, s]));
  const order = Object.keys(inp.notes).sort((x, y) => ((x === from) !== (y === from) ? (x === from ? -1 : 1) : goCompare(x, y)));
  const steps: RawStep[] = [];
  const rewritten: { note: string; count: number }[] = [];
  for (const np of order) {
    let st = byNote.get(np);
    const n = inp.notes[np];
    let refs = 0;
    if (isMarkdownNote(np)) {
      const cur = noteMeta(n, ctx);
      const chs = moveRefRewrites(cur, np, mapPath(np), from, mapPath, (k) => kindIx(k, false), (k) => kindIx(k, true));
      if (chs.length) {
        const pr = planRefChanges(n.text, ctx.inline(), cur, chs);
        st ??= { note: np, text: n.text, edits: [] };
        st.edits = [...pr.edits, ...st.edits];
        if (pr.meta) {
          st.meta = pr.meta;
          st.cur = cur;
          refs = chs.length;
        }
      }
    }
    if (!st) continue;
    steps.push(st);
    const c = st.edits.length + refs;
    if (c > 0) rewritten.push({ note: mapPath(np), count: c });
  }
  if (model2(ctx.projects)) {
    for (const st of steps) {
      if (!st.moveTo) continue;
      const n = inp.notes[st.note];
      const meta = noteMeta(n, ctx);
      if (!['project', 'cycle', 'release'].includes(meta.lumi as string)) continue;
      const oldStem = linkStem(st.note);
      const newStem = linkStem(st.moveTo);
      const aliases = stringList(meta.aliases);
      if (oldStem === newStem || aliases.some((a) => foldStatus(a) === foldStatus(oldStem))) continue;
      const pt = new Patch(meta);
      pt.put('aliases', [...aliases, oldStem]);
      const plan: Plan = { edits: [] };
      withMeta(n.text, noteCtx(ctx, st.note, n), plan, pt.meta());
      st.edits = [...st.edits, ...plan.edits];
      if (plan.meta) {
        if (st.meta?.set) plan.meta.set = { ...plan.meta.set, ...st.meta.set };
        st.meta = plan.meta;
        st.cur = meta;
      }
    }
  }
  return { steps, result: { from, to, rewritten } };
};
