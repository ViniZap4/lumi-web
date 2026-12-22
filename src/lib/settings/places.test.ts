import { describe, expect, it } from 'vitest';
import { findPlaces } from './places.ts';

const L: Record<string, string> = { people: 'Pessoas', calendar: 'Calendário', tasks: 'Tarefas' };
const tabs = Object.keys(L);
const A = [{ key: 'a', username: 'ana', name: 'Ana Prado', server: 'lumi.work.com' }, { key: 'b', username: 'bia', name: 'Bia', server: 'notas.example.org' }];
const B = [{ id: '1', name: 'Cardápios', tabs }, { id: '2', name: 'Tarefas da casa', tabs }];
const find = (q: string) => findPlaces(q, A, B, (t) => L[t]!).map((p) => p.entry + (p.tab ? '/' + p.tab : ''));

describe('findPlaces', () => {
  it('accounts, then books by name, then tabs book by book', () => {
    expect(find('pr')).toEqual(['acct:a']);
    expect(find('tarefas')).toEqual(['book:2', 'book:1/tasks', 'book:2/tasks']);
    expect(find('ca')).toEqual(['book:1', 'book:2', 'book:1/calendar', 'book:2/calendar']);
  });
  it('folds case and accents; every word must match, a tab with one of its own', () => {
    expect(find('CALENDARIO cardapios')).toEqual(['book:1/calendar']);
    expect(find('cardápios')).toEqual(['book:1']);
    expect(find('@bia')).toEqual(['acct:b']);
    expect(find('tarefas nada')).toEqual([]);
  });
  it('nothing without a query', () => expect(find('  ')).toEqual([]));
});
