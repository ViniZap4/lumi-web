import { describe, it, expect } from 'vitest';
import { fold, matches, nextMatch, stepCursor } from './list-motion.ts';

describe('list motions (Início, books level, explorer)', () => {
  it('folds case and accents for every list filter', () => {
    expect(fold('Texto e Citações')).toBe('texto e citacoes');
    expect(matches('Texto e citações', 'CITACOES')).toBe(true);
    expect(matches('Mapa', 'quadro')).toBe(false);
    expect(matches('anything', '  ')).toBe(true);
  });

  it('turns shell motions into a clamped cursor', () => {
    expect(stepCursor({ kind: 'move', n: 5 }, 2, 6)).toBe(5);
    expect(stepCursor({ kind: 'move', n: -9 }, 2, 6)).toBe(0);
    expect(stepCursor({ kind: 'halfPage', dir: 1 }, 0, 40, 10)).toBe(5);
    expect(stepCursor({ kind: 'halfPage', dir: -1 }, 20, 40, 10)).toBe(15);
    expect(stepCursor({ kind: 'page', dir: 1 }, 0, 40, 10)).toBe(10);
    expect(stepCursor({ kind: 'top' }, 7, 9)).toBe(0);
    expect(stepCursor({ kind: 'bottom' }, 0, 9)).toBe(8);
    expect(stepCursor({ kind: 'bottom' }, 0, 0)).toBe(0);
    expect(stepCursor({ kind: 'open' }, 0, 9)).toBeNull();
  });

  it('n / N walk the filtered rows, or jump between matches of the last query', () => {
    const rows = ['Mapa', 'Quadro do projeto', 'Projetos', 'Comece aqui'];
    // Filter on: every shown row matches, so n is j with wrap.
    expect(nextMatch(rows, 3, 1, 'x', 'x')).toBe(0);
    expect(nextMatch(rows, 0, -1, 'x', 'x')).toBe(3);
    // Filter cleared: the last query still finds rows.
    expect(nextMatch(rows, 0, 1, '', 'proj')).toBe(1);
    expect(nextMatch(rows, 1, 1, '', 'proj')).toBe(2);
    expect(nextMatch(rows, 2, 1, '', 'proj')).toBe(1);
    expect(nextMatch(rows, 1, -1, '', 'proj')).toBe(2);
    expect(nextMatch(rows, 0, 1, '', '')).toBeNull();
    expect(nextMatch([], 0, 1, 'a', 'a')).toBeNull();
    expect(nextMatch(rows, 0, 1, '', 'zzz')).toBeNull();
  });
});
