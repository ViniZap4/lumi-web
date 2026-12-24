// The filter for a book's project folders loads after the explorer's own code:
// nothing is hidden until it is there, and then the open list follows.
import { expect, it, vi } from 'vitest';

let arrive: () => void;
vi.mock('./projects2/hidden-folders.svelte.ts', async () => {
  await new Promise<void>((ok) => (arrive = ok));
  return { hiddenFolders: { folders: (v: string) => (v === 'v' ? ['Issues'] : []) } };
});
import { MillerNav } from './miller.svelte.ts';

it('hides the project folders once the filter is in; a folder that is open stays', async () => {
  const note = (id: string, path: string, vault_id: string) => ({ id, path, title: id, vault_id }) as never;
  const list = (v: string) => [note('a', 'Issues/a.md', v), note('b', 'Notas/b.md', v)];
  const [n, open, other] = [new MillerNav(() => list('v')), new MillerNav(() => list('v')), new MillerNav(() => list('w'))];
  open.goTo('Issues');
  const names = (x: MillerNav) => x.entries.map((e) => e.name);
  expect(names(n)).toEqual(['Issues', 'Notas']);
  await vi.waitFor(() => expect(arrive).toBeDefined());
  arrive();
  await vi.waitFor(() => expect(names(n)).toEqual(['Notas']));
  expect(names(other)).toEqual(['Issues', 'Notas']);
  expect(open.dir).toBe('Issues');
  expect(names(open)).toHaveLength(1);
});
