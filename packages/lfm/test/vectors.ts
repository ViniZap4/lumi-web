// Locates the shared conformance vectors (lumi-spec `vectors/`).
//
// Order: $LUMI_SPEC_VECTORS (a `vectors/` directory), else the nearest
// `spec/vectors` walking up from this package (the web-client `spec/`
// submodule, then the umbrella checkout). Without either the suites skip;
// with LUMI_SPEC_REQUIRED=1 a missing checkout is an error instead.
//
// Callers must not dereference vector data outside `it` when `dir` is
// null: a skipped describe body still runs at collection time.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function locate(): string | null {
  const env = process.env.LUMI_SPEC_VECTORS;
  if (env) return fs.existsSync(env) ? path.resolve(env) : null;
  let d = path.dirname(fileURLToPath(import.meta.url));
  for (;;) {
    const c = path.join(d, 'spec', 'vectors');
    if (fs.existsSync(c)) return c;
    const up = path.dirname(d);
    if (up === d) return null;
    d = up;
  }
}

export const vectorsDir: string | null = locate();
if (!vectorsDir && process.env.LUMI_SPEC_REQUIRED === '1') {
  throw new Error('lumi-spec vectors not found: set LUMI_SPEC_VECTORS or check out spec/');
}

/** `family/file` under the vectors dir, or undefined when absent. */
export function readVector<T>(rel: string): T | undefined {
  if (!vectorsDir) return undefined;
  const p = path.join(vectorsDir, rel);
  return fs.existsSync(p) ? (JSON.parse(fs.readFileSync(p, 'utf8')) as T) : undefined;
}

/** Every file under `family/dir`, keyed by its path relative to `family`. */
export function readTree(family: string, dir: string): Map<string, string> {
  const out = new Map<string, string>();
  if (!vectorsDir) return out;
  const base = path.join(vectorsDir, family);
  const walk = (d: string) => {
    if (!fs.existsSync(d)) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out.set(path.relative(base, p).split(path.sep).join('/'), fs.readFileSync(p, 'utf8'));
    }
  };
  walk(path.join(base, dir));
  return out;
}
