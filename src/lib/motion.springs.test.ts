// The named springs against the canonical table (DESIGN-LANGUAGE §6.1,
// Q6): spec/vectors/motion/springs.json in the lumi-spec submodule (or
// the umbrella's spec/ when this repo is checked out inside it).
import { describe, expect, it } from 'vitest';
import { SPRING, springTimes } from './motion.ts';

interface VectorSpring {
  stiffness: number;
  damping: number;
  mass: number;
  zeta: number;
  omega0: number;
  overshoot_pct: number;
  rise90_ms: number;
  settle_ms: number;
}
interface SpringsVector {
  tolerance: { zeta: number; omega0: number; overshoot_pct: number; time_ms: number };
  springs: Record<string, VectorSpring>;
}

const fromSubmodule = import.meta.glob('/spec/vectors/motion/springs.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const fromUmbrella = import.meta.glob('../../../spec/vectors/motion/springs.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const vector = (Object.values(fromSubmodule)[0] ?? Object.values(fromUmbrella)[0]) as SpringsVector | undefined;

describe.skipIf(!vector)('springs: one table for web, Mac and TUI', () => {
  const v = vector as SpringsVector;
  // The describe body still runs when skipped (CI checks out web-client
  // alone, without spec/): no vector, no names.
  const names = v ? Object.keys(v.springs) : [];

  it('has exactly the canonical names', () => {
    expect(Object.keys(SPRING).sort()).toEqual([...names].sort());
  });

  for (const name of names) {
    it(`${name}: stiffness, damping and the derived physics`, () => {
      const want = v.springs[name];
      const got = SPRING[name as keyof typeof SPRING];
      expect(got.params.stiffness).toBe(want.stiffness);
      expect(got.params.damping).toBe(want.damping);
      expect(got.params.mass ?? 1).toBe(want.mass);
      const omega0 = Math.sqrt(want.stiffness / want.mass);
      const zeta = want.damping / (2 * Math.sqrt(want.stiffness * want.mass));
      expect(Math.abs(omega0 - want.omega0)).toBeLessThanOrEqual(v.tolerance.omega0);
      expect(Math.abs(zeta - want.zeta)).toBeLessThanOrEqual(v.tolerance.zeta);
      const t = springTimes(got.params);
      expect(Math.abs(t.rise90 - want.rise90_ms)).toBeLessThanOrEqual(v.tolerance.time_ms);
      expect(Math.abs(t.settle - want.settle_ms)).toBeLessThanOrEqual(v.tolerance.time_ms);
      expect(Math.abs(t.overshoot - want.overshoot_pct)).toBeLessThanOrEqual(v.tolerance.overshoot_pct);
      // The CSS duration is settle_ms rounded up to 10 ms.
      expect(got.ms).toBe(Math.ceil(want.settle_ms / 10) * 10);
    });
  }
});
