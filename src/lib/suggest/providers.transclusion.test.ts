// Heading suggestions for transclusion (SPEC-PARTE2 §14): `![[nota#`
// lists the target's headings like `[[nota#`, and headings match by slug.
import { describe, it, expect } from 'vitest';
import { suggest, type IndexView, type SuggestInput } from './providers.ts';
import type { NoteSummary } from '../types.ts';

const note = (id: string, path: string, title: string): NoteSummary => ({ id, vault_id: 'v', path, title, created_at: '', updated_at: '' });
const NOTES = [note('plano', 'plano.md', 'Plano'), note('self', 'me.md', 'Me')];
const IDX: IndexView = {
  notes: () => NOTES,
  selfID: () => 'self',
  tags: () => [],
  fmKeys: () => [],
  media: () => [],
  headings: (id) => (id === 'plano' ? ['Título com Acentuação', 'Riscos'] : id === 'self' ? ['Mine'] : null),
  blocks: (id) => (id === 'plano' ? ['risco-1'] : null),
  languages: () => [],
};
function at(text: string): SuggestInput {
  const i = text.indexOf('|');
  const before = i < 0 ? text : text.slice(0, i);
  const after = i < 0 ? '' : text.slice(i + 1);
  return { before, after, pos: before.length, inCode: false, closingFence: false, fmAbove: null, explicit: false };
}

describe('transclusion heading suggestions', () => {
  it('![[nota# lists headings and closes the embed', () => {
    const r = suggest(at('![[plano#ri'), IDX)!;
    expect(r.items[0]).toMatchObject({ label: 'Riscos', kind: 'heading', insert: 'Riscos]]' });
    expect(r.from).toBe('![[plano#'.length);
  });
  it('![[nota#^ lists block ids; ![[# is the current note', () => {
    expect(suggest(at('![[plano#^ri'), IDX)!.items[0]).toMatchObject({ label: '^risco-1', kind: 'block' });
    expect(suggest(at('![[#'), IDX)!.items.map((x) => x.label)).toEqual(['Mine']);
  });
  it('headings match by slug too', () => {
    expect(suggest(at('![[plano#título-com'), IDX)!.items[0].label).toBe('Título com Acentuação');
    expect(suggest(at('[[plano#titulo-com-acentuacao'), IDX)!.items[0].label).toBe('Título com Acentuação');
  });
});
