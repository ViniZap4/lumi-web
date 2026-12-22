// An embed of a file whose path no wikilink can hold becomes `![…](…)` when
// the move would break it (SPEC-OPS §7.8): the shared vectors have links and
// transclusions, not files.
import { expect, it } from 'vitest';
import { runMulti } from './run.ts';
import { apply } from './edits.ts';

it.each([
  ['![[i.png]]', '![i.png](C%23/i.png)'],
  ['![[i.png|50%]]', '![i.png|50%](C%23/i.png)'],
  ['![[i.png|foto|100x50|left]]', '![foto|100x50|left](C%23/i.png)'],
  ['![[i.png|a\\|b]]', '![a\\|b](C%23/i.png)'],
  ['| ![[i.png\\|foto\\|50%]] |', '| ![foto\\|50%](C%23/i.png) |'],
  ['[[i.png|a [b]]]', '[a \\[b](C%23/i.png)]'],
])('%s', (before, after) => {
  // In `C#/` the bare name is the file beside the note; at the root, another.
  const r = runMulti('note.move', { notes: { 'C#/n.md': { text: before } }, paths: ['C#/i.png', 'i.png'] }, { path: 'C#/n.md', to: 'n.md' }, {});
  if (!r.ok) throw new Error(JSON.stringify(r));
  expect(apply(before, r.out.steps[0].edits ?? [])).toBe(after);
  expect(r.out.result).not.toHaveProperty('left');
});
