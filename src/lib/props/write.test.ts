// The write of one typed property (SPEC-PROPRIEDADES §4, §9): which op,
// which args, and when nothing is written.

import { describe, expect, it } from 'vitest';
import { propResolve } from './types.ts';
import { planPropRemove, planPropWrite, type PropField } from './write.ts';

const issue = (id: string, value: unknown, builtin = true): PropField => ({
  id,
  desc: propResolve(id, value, { issue: true }),
  value,
  empty: value == null || value === '' || (Array.isArray(value) && !value.length),
  builtin,
});
const fresh = (id: string): PropField => ({ id, desc: propResolve(id, undefined, { issue: true }), value: null, empty: true, builtin: false });

describe('planPropWrite', () => {
  it('a built-in issue.set field goes through issue.set', () => {
    expect(planPropWrite(issue('due', '2026-12-01'), '2026-12-24')).toEqual({ kind: 'issue.set', field: 'due', value: '2026-12-24' });
    expect(planPropWrite(issue('assignee', 'ana'), '@bia')).toEqual({ kind: 'issue.set', field: 'assignee', value: 'bia' });
  });

  it('target and epic resolve as built-ins but are frontmatter keys (issue.set refuses them)', () => {
    expect(planPropWrite(issue('target', '2026-12-01'), '2026-12-24')).toEqual({ kind: 'note.meta.set', args: { set: { target: '2026-12-24' } } });
    expect(planPropWrite(issue('epic', null), 'Issues/E-1 Raiz.md')).toEqual({ kind: 'note.meta.set', args: { set: { epic: 'Issues/E-1 Raiz.md' } } });
  });

  it('labels and projects write {add, remove} deltas; projects never empties', () => {
    expect(planPropWrite(issue('labels', ['web', 'api']), ['#web', 'mac'])).toEqual({ kind: 'issue.set', field: 'labels', value: { add: ['mac'], remove: ['api'] } });
    expect(planPropWrite(issue('labels', ['web']), ['web'])).toEqual({ kind: 'none' });
    expect(planPropWrite(issue('projects', ['P.md']), [])).toEqual({ kind: 'need-one' });
  });

  it('a kept built-in is never cleared and an unchanged value writes nothing', () => {
    expect(planPropWrite(issue('status', 'todo'), null)).toEqual({ kind: 'none' });
    expect(planPropWrite(issue('priority', 'p1'), 'p1')).toEqual({ kind: 'none' });
  });

  it('other keys go through note.meta.set; clearing unsets, clearing an empty key does nothing', () => {
    const f: PropField = { id: 'revisor', desc: propResolve('revisor', '@ana', {}), value: '@ana', empty: false, builtin: false };
    expect(planPropWrite(f, 'bia')).toEqual({ kind: 'note.meta.set', args: { set: { revisor: '@bia' } } });
    expect(planPropWrite(f, null)).toEqual({ kind: 'note.meta.set', args: { unset: ['revisor'] } });
    expect(planPropWrite(fresh('cliente'), '')).toEqual({ kind: 'none' });
  });

  it('the inline text of a new untyped key is typed on save (propCoerce)', () => {
    expect(planPropWrite(fresh('pontos'), '3')).toEqual({ kind: 'note.meta.set', args: { set: { pontos: 3 } } });
    expect(planPropWrite(fresh('pago'), 'true')).toEqual({ kind: 'note.meta.set', args: { set: { pago: true } } });
    expect(planPropWrite(fresh('versao'), '0042')).toEqual({ kind: 'note.meta.set', args: { set: { versao: '0042' } } });
  });

  it('an existing text value stays text', () => {
    const f: PropField = { id: 'codigo', desc: propResolve('codigo', 'abc', {}), value: 'abc', empty: false, builtin: false };
    expect(planPropWrite(f, '3')).toEqual({ kind: 'note.meta.set', args: { set: { codigo: '3' } } });
  });
});

describe('planPropRemove', () => {
  it('unsets through the route of the key', () => {
    expect(planPropRemove(issue('due', '2026-12-01'))).toEqual({ kind: 'issue.set', field: 'due', value: null });
    expect(planPropRemove(issue('target', '2026-12-01'))).toEqual({ kind: 'note.meta.set', args: { unset: ['target'] } });
    const f: PropField = { id: 'cliente', desc: propResolve('cliente', 'Acme', {}), value: 'Acme', empty: false, builtin: false };
    expect(planPropRemove(f)).toEqual({ kind: 'note.meta.set', args: { unset: ['cliente'] } });
  });

  it('refuses kept built-ins and read-only keys; an empty built-in is a no-op', () => {
    expect(planPropRemove(issue('type', 'bug'))).toEqual({ kind: 'keep' });
    const ro: PropField = { id: 'revisão', desc: propResolve('revisão', 'x', {}), value: 'x', empty: false, builtin: false };
    expect(planPropRemove(ro)).toEqual({ kind: 'read-only' });
    expect(planPropRemove(issue('due', null))).toEqual({ kind: 'none' });
  });
});
