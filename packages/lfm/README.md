# @lumi/lfm

The pure, DOM-free parts of LFM, the lumi markdown dialect
([`docs/SPEC-LFM.md`](https://github.com/ViniZap4/lumi/blob/main/docs/SPEC-LFM.md)),
as the lumi web client runs them. Every module is held to the shared
conformance vectors in [lumi-spec](https://github.com/ViniZap4/lumi-spec)
(`vectors/transclusion`, `vectors/taskstatus`), which the Mac and the TUI
run too.

ESM only, typed (`.d.ts`), no runtime dependencies, no DOM: it runs in
browsers, Node 20+, Deno, Bun and workers.

## Modules

| Import | Spec | Exports |
|---|---|---|
| `@lumi/lfm/frontmatter` | SPEC-LFM §2.2 | `stripFrontmatter(src)`, `splitFrontmatter(src) → {frontmatter, body}` |
| `@lumi/lfm/fragment` | SPEC-LFM §3.16 | `fragment(body, subpath)`, `slug(text)`, `parseSubpath`, `locate`, `headingsOf`, `blockIdsOf`, `headingAtOrAbove` |
| `@lumi/lfm/expand` | SPEC-LFM §3.16 | `expandPlan(book, host)`, `TransclusionBudget`, `MAX_DEPTH` (3), `MAX_PER_NOTE` (20), `embedLines` |
| `@lumi/lfm/embed-params` | SPEC-LFM §3.7, §3.11, §3.14 | `parseWikiEmbed`, `parseImageAlt`, `parseSize`, `parseAlign`, `wikiKind`, `fileKind`, `videoHost` |
| `@lumi/lfm/status` | SPEC-PROJECTS §2, LFM 1.3 | `DEFAULT_TASK_STATUSES`, `TASK_MODIFIERS`, `parseCheckbox`, `StatusSet`, `statusSetOf`, `statusDone` |
| `@lumi/lfm/status-validate` | SPEC-PROJECTS §2 | `validateTaskStatuses(list)`: `''` when valid, else an English reason |
| `@lumi/lfm` | | everything above |

Import the subpath you need: the package has no side effects, but subpaths
keep a bundler from even looking at the rest.

## Usage

```ts
import { splitFrontmatter } from '@lumi/lfm/frontmatter';
import { fragment, slug } from '@lumi/lfm/fragment';
import { statusSetOf } from '@lumi/lfm/status';

const { frontmatter, body } = splitFrontmatter(fileText);
fragment(body, 'Riscos#Mitigação'); // the section's markdown, or null (not found)
fragment(body, '^risco-1');         // a block by its ^id
slug('Olá Mundo');                  // 'olá-mundo'

const set = statusSetOf(bookStatuses); // null → the default registry
set.of('/').type;                     // 'IN_PROGRESS'
set.of('/').next;                     // the symbol a click cycles to
```

`fragment` is line based on purpose: it gives the same answer whatever
markdown parser renders the result.

## What is not here

- **The render tree.** SPEC-LFM keeps one renderer per client; the web
  renderer is marked + DOMPurify and its tree adapter reads the DOM, so it
  stays in the app. A DOM-free parse-to-tree package would be a second
  parser and needs a spec decision first.
- Formulas (SPEC-SHEETS), slides (SPEC-SLIDES) and chart data (SPEC-CHARTS)
  are specified but not implemented in any client yet, and their vector
  families do not exist yet. They become `@lumi/formulas`, `@lumi/slides`
  and `@lumi/chart-data` in this workspace when they land.

## Stability

`0.x`, private (not on a registry). The behaviour the vectors pin is
stable: it changes only with an LFM version bump (SPEC-LFM §9). Export
names and signatures may still change before `1.0`.

## Development

From `web-client/`:

```bash
npm run packages:check   # tsc with lib ES2022 only: a DOM reference fails
npm run packages:test    # vitest over the vectors
npm run packages:build   # dist/
npm run packages:clean
```

The vectors come from `$LUMI_SPEC_VECTORS` (a `vectors/` directory), else
the nearest `spec/vectors` above this package. Without either the suites
skip; `LUMI_SPEC_REQUIRED=1` turns that into a failure.

The web app imports the TypeScript source through the `lumi-source` export
condition (`vite.config.js`, `vitest.config.ts`, `tsconfig.json`); plain
consumers get `dist/`.

License: AGPL-3.0-only, like lumi-web.
