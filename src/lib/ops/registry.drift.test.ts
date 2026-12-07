// The embedded registry (registry.gen.ts) must equal lumi-spec's
// ops/registry.json, and every planner op must be a registry op.
// Regenerate with `node scripts/gen-ops-registry.mjs [spec]`. Skips when
// spec/ is absent (CI checks out web-client alone).

import { describe, expect, it } from 'vitest';
import { OPS_REGISTRY, opEntry } from './registry.ts';
import { plannerNames } from './run.ts';

const fromSubmodule = import.meta.glob('/spec/ops/registry.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const fromUmbrella = import.meta.glob('../../../../spec/ops/registry.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const spec = Object.values(fromSubmodule)[0] ?? Object.values(fromUmbrella)[0];

describe.skipIf(!spec)('ops registry drift (lumi-spec ops/registry.json)', () => {
  it('registry.gen.ts equals the spec registry', () => {
    expect(JSON.parse(JSON.stringify(OPS_REGISTRY))).toEqual(spec);
  });
});

describe('ops registry', () => {
  it('every planner op is in the registry with executor "planner"', () => {
    const { single, multi } = plannerNames();
    for (const n of single) expect(opEntry(n)?.scope, n).toBe('note');
    // SPEC-DATES D1: vault-scope planners count as multi-note planners.
    for (const n of multi) expect(['multi', 'vault'], n).toContain(opEntry(n)?.scope);
    for (const n of [...single, ...multi]) expect(opEntry(n)?.executor, n).toBe('planner');
  });

  // Projects v2 (SPEC-PROJECTS-V2 P0): the registry and the Go planners landed
  // first; the TS ports arrive with the client waves (P1+). Shrink this list
  // as each op is ported.
  const PENDING_PORT = new Set([
    'issue.rerank', 'issue.relink', 'issue.remap', 'project.migrate',
    'cycle.create', 'cycle.set', 'cycle.plan', 'cycle.close', 'release.create', 'release.set',
  ]);

  // P2.1 decision (web): there are no local books on the web, every book is
  // bound, so these ops are headless writes to the server executor
  // (api.ts ops() + the "Desfazer" toast). Their Go planners are not ported.
  const EXECUTOR_ONLY = new Set(['issue.adopt', 'issue.release', 'issue.relocate', 'project.set']);

  it('every planner-executed registry op has a planner', () => {
    const { single, multi } = plannerNames();
    const planned = new Set([...single, ...multi]);
    const missing = OPS_REGISTRY.ops
      .filter((o) => o.executor === 'planner' && !planned.has(o.name) && !PENDING_PORT.has(o.name) && !EXECUTOR_ONLY.has(o.name))
      .map((o) => o.name);
    expect(missing).toEqual([]);
  });
});
