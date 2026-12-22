// A folder moved with relink own, one call per note in any order: every link
// between the moved notes keeps working (go/ops TestNoteMoveOwnFolder).
import { expect, it } from 'vitest';
import { runMulti } from './run.ts';
import { apply } from './edits.ts';
import { LinkIndex, scanLinks } from './links.ts';

const orders = ['abc', 'cba', 'bac', 'acb'];
it.each(['New', 'x/y/New'].flatMap((d) => orders.map((o) => [d, o] as const)))('to %s in the order %s', (dest, order) => {
  let notes: Record<string, { text: string }> = {
    'Old/a.md': { text: '[b](b.md) [c](<c.md#Fim>) ![i](../att/i.png)\n' },
    'Old/b.md': { text: '[a](a.md) [c](/Old/c.md) [o](../out.md)\n' },
    'Old/c.md': { text: '[a](./a.md) [b](../Old/b.md)\n' },
    'out.md': { text: '[a](Old/a.md)\n' },
  };
  const moved: Array<{ from: string; to: string }> = [];
  for (const s of order) {
    const mv = { from: `Old/${s}.md`, to: `${dest}/${s}.md` };
    const r = runMulti('note.move', { notes, paths: ['att/i.png'] }, { path: mv.from, to: mv.to, relink: 'own' }, { moved });
    if (!r.ok) throw new Error(JSON.stringify(r));
    const after = { ...notes };
    for (const st of r.out.steps) {
      const text = apply(notes[st.note!].text, st.edits ?? []);
      delete after[st.note!];
      after[st.move_to ?? st.note!] = { text };
    }
    notes = after;
    moved.push(mv);
  }
  expect(notes['out.md'].text).toBe('[a](Old/a.md)\n');
  const ix = new LinkIndex([...Object.keys(notes), 'att/i.png']);
  const at = (n: string) => scanLinks(notes[`${dest}/${n}.md`].text, 0).map((l) => ix.resolveMarkdown(`${dest}/${n}.md`, l.dest));
  const d = (n: string) => `${dest}/${n}.md`;
  expect([at('a'), at('b'), at('c')]).toEqual([[d('b'), d('c'), 'att/i.png'], [d('a'), d('c'), 'out.md'], [d('a'), d('b')]]);
});
it.each([null, '', 'Own', 1])('relink %j is refused, not defaulted', (relink) => {
  expect(runMulti('note.move', { notes: { 'a.md': { text: '' } }, paths: [] }, { path: 'a.md', to: 'b.md', relink }, {})).toMatchObject({ ok: false, error: { code: 'invalid_args' } });
});
