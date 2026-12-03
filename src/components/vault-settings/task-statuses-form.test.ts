import { describe, expect, it } from 'vitest';
import { cloneDefaults, moveRow, newRow, registryError, removeRow, renameSymbol } from './task-statuses-form.ts';

describe('Tarefas tab helpers (SPEC-PROJECTS §2.1)', () => {
  it('the defaults are valid', () => {
    expect(registryError(cloneDefaults())).toBe('');
  });
  it('pt-BR messages for each rule', () => {
    const d = cloneDefaults();
    expect(registryError([])).toMatch(/de 1 a 64/);
    expect(registryError(d.map((s) => (s.symbol === '/' ? { ...s, symbol: '-' } : s)))).toMatch(/repetido/);
    expect(registryError(d.map((s) => (s.symbol === '/' ? { ...s, symbol: ']' } : s)))).toMatch(/inválido/);
    expect(registryError(d.map((s) => (s.symbol === '/' ? { ...s, name: '' } : s)))).toMatch(/1 a 40/);
    expect(registryError(d.map((s) => (s.symbol === '/' ? { ...s, next: 'Z' } : s)))).toMatch(/próximo/);
    expect(registryError(d.map((s) => (s.symbol === 'x' ? { ...s, type: 'TODO' } : s)))).toMatch(/\[x\]/);
    expect(registryError(d.filter((s) => s.symbol !== ' ').map((s) => (s.next === ' ' ? { ...s, next: 'x' } : s)))).toMatch(/espaço/);
  });
  it('row edits keep next pointers valid', () => {
    const d = cloneDefaults();
    const i = d.findIndex((s) => s.symbol === '-');
    expect(registryError(removeRow(d, i))).toBe('');
    const r = renameSymbol(d, d.findIndex((s) => s.symbol === '*'), '+');
    expect(r.find((s) => s.symbol === '+')?.next).toBe('+');
    expect(registryError(r)).toBe('');
    const n = [...d, newRow(d)];
    expect(registryError(n)).toBe('');
    expect(moveRow(d, 0, 1)[1].symbol).toBe(' ');
  });
});
