// The typed-properties family (lumi-spec vectors/props/cases.json,
// SPEC-PROPRIEDADES) against the TS port. Skips without spec/.

import { describe, expect, it } from 'vitest';
import { noteRef, parseDateInput, propCoerce, propResolve, propRoute, type PropDesc } from './types.ts';

interface Cases {
  today: string;
  notes: string[];
  schema: Record<string, unknown>;
  resolve: { name: string; key: string; value: unknown; issue?: boolean; schema?: boolean; expect: PropDesc }[];
  note_ref: { name: string; value: string; expect: string | null }[];
  date_input: { name: string; input: string; time?: boolean; expect: string | null }[];
  route: { name: string; key: string; issue: boolean; expect: string }[];
  coerce: { name: string; input: string; expect: string | number | boolean }[];
}

const fromSubmodule = import.meta.glob('/spec/vectors/props/cases.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const fromUmbrella = import.meta.glob('../../../../spec/vectors/props/cases.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const file = (Object.values(fromSubmodule)[0] ?? Object.values(fromUmbrella)[0]) as Cases | undefined;

describe.skipIf(!file)('props vectors (lumi-spec vectors/props)', () => {
  const c: Cases = file ?? { today: '', notes: [], schema: {}, resolve: [], note_ref: [], date_input: [], route: [], coerce: [] };
  it.each(c.resolve.map((x) => [x.name, x] as const))('resolve: %s', (_n, x) => {
    expect(propResolve(x.key, x.value, { issue: x.issue, schema: x.schema ? c.schema : null, notes: c.notes })).toEqual(x.expect);
  });
  it.each(c.note_ref.map((x) => [x.name, x] as const))('note_ref: %s', (_n, x) => {
    expect(noteRef(x.value, c.notes)).toBe(x.expect);
  });
  it.each(c.date_input.map((x) => [x.name, x] as const))('date_input: %s', (_n, x) => {
    expect(parseDateInput(x.input, c.today, !!x.time)).toBe(x.expect);
  });
  it.each(c.route.map((x) => [x.name, x] as const))('route: %s', (_n, x) => {
    expect(propRoute(x.key, x.issue)).toBe(x.expect);
  });
  it.each(c.coerce.map((x) => [x.name, x] as const))('coerce: %s', (_n, x) => {
    expect(propCoerce(x.input)).toBe(x.expect);
  });
});
