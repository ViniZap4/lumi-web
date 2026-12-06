// lumi-reading/1 conformance (docs/SPEC-LEITURA.md §3.8): every case of
// spec/vectors/reading/*.cases.json against the TS port. Vectors come from
// the `spec/` submodule or the umbrella checkout's `spec/`; without either
// the suite is skipped, unless LUMI_SPEC_REQUIRED=1.

import { describe, expect, it } from 'vitest';
import { anchorFor, build, effectiveWPM, graphemes, holdMS, orp, progress, resolve, timeLeft, timeline, tokenDelay, type Config, type Doc, type Kind, type Pause } from './model.ts';

interface WireConfig {
  wpm: number;
  chunk: number;
  pause_scale: number;
  ramp: boolean;
  ramp_max: number;
  code: Config['code'];
  table: Config['table'];
  footnotes: boolean;
  lang: string;
}
const cfgOf = (c: WireConfig): Config => ({ wpm: c.wpm, chunk: c.chunk, pauseScale: c.pause_scale, ramp: c.ramp, rampMax: c.ramp_max, code: c.code, table: c.table, footnotes: c.footnotes, lang: c.lang });

type Files = Record<string, { cases: any[]; holds?: any[] }>;
const a = import.meta.glob('/spec/vectors/reading/*.cases.json', { eager: true, import: 'default' }) as Record<string, any>;
const b = import.meta.glob('../../../../spec/vectors/reading/*.cases.json', { eager: true, import: 'default' }) as Record<string, any>;
const found = Object.keys(a).length ? a : b;
const files: Files = {};
for (const [p, d] of Object.entries(found)) files[p.slice(p.lastIndexOf('/') + 1).replace('.cases.json', '')] = d;
const have = Object.keys(files).length === 6;
if (!have && import.meta.env.LUMI_SPEC_REQUIRED === '1') throw new Error('reading vectors not found (spec/ submodule missing)');

/** JSON-equal: `undefined` fields (omitted in the wire form) are dropped. */
const wire = (v: unknown): unknown => JSON.parse(JSON.stringify(v));

describe.skipIf(!have)('reading vectors (lumi-reading/1, web)', () => {
  for (const suite of ['tokens', 'blocks'] as const) {
    describe(suite, () => {
      for (const c of files[suite]?.cases ?? []) {
        it(c.name, () => {
          const p = build(c.tree as Doc, cfgOf(c.config));
          expect(wire(p.segs)).toEqual(c.expect.segments);
          expect(p.tokens).toBe(c.expect.tokens);
          // properties: ORP inside its token; an anchor round-trips to its token
          p.segs.forEach((s, j) => {
            if (s.seg !== 'token' || s.kind === 'marker') return;
            expect(s.orp).toBeGreaterThanOrEqual(0);
            expect(s.orp).toBeLessThan(graphemes(s.text).length);
            let at = resolve(p, anchorFor(p, j)).seg;
            while (at < p.segs.length && !(p.segs[at]!.seg === 'token' && (p.segs[at] as { kind: Kind }).kind !== 'marker')) at++;
            expect(at).toBe(j);
          });
        });
      }
    });
  }

  describe('orp', () => {
    for (const c of files.orp?.cases ?? []) it(c.name, () => expect(orp(c.text)).toBe(c.expect));
  });

  describe('delay', () => {
    for (const c of files.delay?.cases ?? []) {
      it(c.name, () => {
        const cfg = cfgOf(c.config);
        expect(tokenDelay(c.text, c.kind as Kind, c.pause as Pause, effectiveWPM(cfg, c.ramp_index), cfg.pauseScale)).toBe(c.expect);
      });
    }
    for (const h of files.delay?.holds ?? []) it(`hold ${h.name}`, () => expect(holdMS(h.ms, h.pause_scale)).toBe(h.expect));
  });

  describe('eta', () => {
    for (const c of files.eta?.cases ?? []) {
      it(c.name, () => {
        const cfg = cfgOf(c.config);
        const p = build(c.tree as Doc, cfg);
        const steps = timeline(p, cfg, c.from, c.ramp_index);
        // `steps` is omitted from the empty and the very large cases
        if (c.expect.steps) expect(steps).toEqual(c.expect.steps);
        else expect(steps.length === 0 || steps.length > 50).toBe(true);
        const t = timeLeft(p, cfg, c.from, c.ramp_index);
        expect(t.ms).toBe(c.expect.ms);
        expect(t.shownS).toBe(c.expect.shown_s);
        expect(progress(p, c.from)).toEqual([c.expect.read, c.expect.total]);
        // property: the sum of the chunk-1 token delays equals the ETA when no ramp, chunk 1
        if (cfg.chunk === 1 && !cfg.ramp) {
          const sum = p.segs.slice(c.from).reduce((n, s) => n + (s.seg === 'token' ? s.delay : s.ms), 0);
          expect(sum).toBe(t.ms);
        }
      });
    }
  });

  describe('resume', () => {
    for (const c of files.resume?.cases ?? []) {
      it(c.name, () => {
        const p = build(c.tree as Doc, { wpm: 250, chunk: 1, pauseScale: 1, ramp: false, rampMax: 0, code: 'unit', table: 'unit', footnotes: false, lang: '' });
        expect(resolve(p, c.anchor)).toEqual({ step: c.expect.step, seg: c.expect.seg });
      });
    }
  });
});
