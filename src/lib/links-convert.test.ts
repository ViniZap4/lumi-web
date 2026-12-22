import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { NoteSummary } from './types.ts';

const applied: Array<{ from: number; to: number; insert: string }[]> = [];
const calls: Array<{ calls: unknown; o: unknown }> = [];
vi.mock('./editor-boot.ts', () => ({ applyAsOp: (_s: unknown, edits: { from: number; to: number; insert: string }[]) => applied.push(edits) }));
vi.mock('./api.ts', () => ({
  ops: vi.fn(async (_v: string, c: unknown, o: { dryRun?: boolean } = {}) => {
    calls.push({ calls: c, o });
    const op = (c as Array<{ op: string }>)[0].op;
    if (op === 'note.move') return { changeset_id: o.dryRun ? undefined : 'cs1', results: [{ ok: true, op, result: { from: 'a.md', to: 'b/a.md', rewritten: [{ note: 'x.md', count: 2 }, { note: 'b/a.md', count: 1 }] } }], partial: false };
    return { changeset_id: o.dryRun ? undefined : 'cs2', results: [{ ok: true, op, result: { converted: 3, skipped: [], notes_changed: 2 } }], partial: false };
  }),
}));

const { planConvert, planConvertRefs, planMoves, wikiTargetsFor, moveCounts, explicitLinkEdits } = await import('./links-convert.ts');

const n = (path: string, title = ''): NoteSummary => ({ id: path, vault_id: 'v', path, title, created_at: '', updated_at: '' });
const BOOK = [n('Comece aqui.md'), n('Formatação/Texto e citações.md', 'Texto e citações'), n('a/plano.md'), n('b/plano.md')];

beforeEach(() => {
  applied.length = 0;
  calls.length = 0;
});

describe('links.convert on a live note', () => {
  it('plans locally, previews skips, re-plans on apply and writes one op', async () => {
    let text = 'Veja [[Texto e citações#Citações]] e [[plano]] e [[nada]].';
    const live = { readOnly: false, ytext: { toString: () => text } } as never;
    const plan = await planConvert('v', BOOK, { scope: 'note', note: 'Comece aqui.md' }, live);
    expect(plan.result.converted).toBe(1);
    expect(plan.result.skipped.map((s) => s.reason)).toEqual(['ambiguous', 'missing']);
    text = 'Novo. ' + text; // the note moved on before "Converter"
    await plan.apply();
    expect(applied).toHaveLength(1);
    expect(applied[0]).toHaveLength(1);
    expect(calls).toHaveLength(0);
  });
  it('the book goes through the executor: dry run, then the write', async () => {
    const plan = await planConvert('v', BOOK, { scope: 'book' }, null);
    expect(plan.result.converted).toBe(3);
    const r = await plan.apply();
    expect(r.changesetID).toBe('cs2');
    expect(calls.map((c) => (c.o as { dryRun?: boolean }).dryRun ?? false)).toEqual([true, false]);
  });
});

describe('single-link targets and move counts', () => {
  it('finds the source text of a rendered wikilink', () => {
    expect(wikiTargetsFor('x [[plano|o plano]] y [[plano]] `[[plano]]`', 'plano')).toEqual([{ text: '[[plano|o plano]]' }, { text: '[[plano]]' }]);
    expect(wikiTargetsFor('[[Texto e citações#H]]', 'Texto e citações#H')).toEqual([{ text: '[[Texto e citações#H]]' }]);
  });
  it('"Atualizar N links em M notas"', async () => {
    const p = await planMoves('v', [{ path: 'a.md', to: 'b/a.md' }]);
    expect(p.counts).toEqual({ links: 3, notes: 2 });
    expect(p.others).toEqual({ links: 2, notes: 1 });
    expect(moveCounts([{ rewritten: [{ note: 'x', count: 1 }] }, { rewritten: [{ note: 'x', count: 2 }] }])).toEqual({ links: 3, notes: 1 });
    expect(await p.apply()).toMatchObject({ changesetID: 'cs1', moved: 1, failed: null });
  });
});

describe('an ambiguous wikilink made explicit for the picked note', () => {
  it('keeps fragment and alias, one edit per occurrence', () => {
    const text = 'a [[plano]] b [[plano|o plano]] c [[plano#Escopo]] ![[plano]]';
    const es = explicitLinkEdits(text, 'plano', 'Comece aqui.md', { path: 'a/plano.md', title: 'Plano A' });
    expect(es.map((e) => e.insert)).toEqual(['[Plano A](a/plano.md)', '[o plano](a/plano.md)']);
    expect(explicitLinkEdits(text, 'plano#Escopo', 'b/x.md', { path: 'a/plano.md' }).map((e) => e.insert)).toEqual(['[Escopo](../a/plano.md#Escopo)']);
  });
});

describe('links.convert {part: frontmatter} (Option A)', () => {
  it('dry-runs the whole book, then writes one changeset', async () => {
    const plan = await planConvertRefs('v');
    expect(calls[0]).toEqual({ calls: [{ op: 'links.convert', args: { scope: 'book', part: 'frontmatter', to: 'markdown', dry_run: true } }], o: { dryRun: true } });
    expect(plan.result.converted).toBe(3);
    const out = await plan.apply();
    expect(calls[1].calls).toEqual([{ op: 'links.convert', args: { scope: 'book', part: 'frontmatter', to: 'markdown' } }]);
    expect(out.changesetID).toBe('cs2');
  });
});
