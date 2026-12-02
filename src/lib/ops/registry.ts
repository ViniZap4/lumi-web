// The lumi-ops/1 registry (SPEC-OPS §3), embedded from lumi-spec by
// scripts/gen-ops-registry.mjs into registry.gen.ts. Its own lazy chunk:
// only the headless client and the palette need it, never a planner.

import { OPS_REGISTRY, type OpName } from './registry.gen.ts';

export interface OpEntry {
  name: string;
  version: number;
  summary: string;
  summary_pt: string;
  caps: string[];
  read: boolean;
  destructive: boolean;
  idempotent: boolean;
  kinds: string[];
  scope: 'note' | 'multi' | 'vault';
  executor: 'planner' | 'server';
  aliases?: { mcp?: string; cli?: string; ex?: string };
  notes?: string;
  args: unknown;
}

export interface OpsRegistry {
  $schema?: string;
  contract: string;
  version: string;
  spec?: string;
  $defs: Record<string, unknown>;
  ops: OpEntry[];
}

export { OPS_REGISTRY, type OpName };

const byName = new Map(OPS_REGISTRY.ops.map((o) => [o.name, o]));

/** The registry entry of an op, or null for an unknown name. */
export function opEntry(name: string): OpEntry | null {
  return byName.get(name) ?? null;
}
