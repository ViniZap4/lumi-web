// Mirrors spec/go/ops/meta_flow_test.go: readFrontmatter keeps nested flow
// collections whole (lumi-flow's `[ [A], [B, C] ]`, SPEC-QUADRO-VIVO §2.2)
// and reads flow maps as objects.
import { describe, expect, it } from 'vitest';
import { readFrontmatter } from './meta.ts';
import { BoardFlowKey, normalizeBoardFlow, readBoardFlow } from './boardflow.ts';

describe('readFrontmatter: nested flow collections', () => {
  const text =
    '---\n' +
    'kanban-plugin: board\n' +
    'lumi-flow:\n' +
    '  steps: [ [Backlog], [A fazer], [Revisão, Reprovado], [Concluído] ]\n' +
    '  to: {Revisão: [Concluído, Reprovado], Reprovado: [Fazendo]}\n' +
    '  policy: free\n' +
    'grid: [[1, 2], [3]]\n' +
    'quoted: ["a, b", \'c, d\', [e]]\n' +
    'tags: [x, y]\n' +
    "tpl: '{{date}}'\n" +
    'raw: {not a map}\n' +
    '---\n\nbody\n';
  const m = readFrontmatter(text)!;
  it('keeps steps and maps whole', () => {
    const flow = m[BoardFlowKey] as Record<string, unknown>;
    expect(flow.steps).toEqual([['Backlog'], ['A fazer'], ['Revisão', 'Reprovado'], ['Concluído']]);
    expect(flow.to).toEqual({ Revisão: ['Concluído', 'Reprovado'], Reprovado: ['Fazendo'] });
    expect(m.grid).toEqual([[1, 2], [3]]);
    expect(m.quoted).toEqual(['a, b', 'c, d', ['e']]);
    expect(m.tags).toEqual(['x', 'y']);
  });
  it('leaves {{date}} and non-pair braces as strings', () => {
    expect(m.tpl).toBe('{{date}}');
    expect(m.raw).toBe('{not a map}');
  });
  it('the external meta validates like the inline reader', () => {
    const lanes = ['Backlog', 'A fazer', 'Fazendo', 'Revisão', 'Reprovado', 'Concluído'];
    const f = normalizeBoardFlow(m[BoardFlowKey], lanes);
    expect(readBoardFlow(text, lanes).flow).toEqual(f);
  });
});
