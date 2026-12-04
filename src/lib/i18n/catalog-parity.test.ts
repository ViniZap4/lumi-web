// Catalog parity: every pt-BR catalog (catalog/<ns>.ts) has an English
// twin (catalog/<ns>.en.ts) with exactly the same keys, no empty value,
// the same `{param}` names and the same array lengths. The types already
// reject missing keys (`satisfies Catalog<…>`); this catches the rest.
import { describe, it, expect } from 'vitest';

const pt = import.meta.glob<{ messages: unknown }>(['./catalog/*.ts', '!./catalog/*.en.ts'], { eager: true });
const en = import.meta.glob<{ default: unknown }>('./catalog/*.en.ts', { eager: true });

const nameOf = (p: string) => /\/([^/]+?)(\.en)?\.ts$/.exec(p)![1];
const params = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');

function walk(a: unknown, b: unknown, path: string, out: string[]): void {
  if (typeof a === 'string') {
    if (typeof b !== 'string') return void out.push(`${path}: not a string in en`);
    if (!a.trim()) out.push(`${path}: empty in pt-BR`);
    if (!b.trim()) out.push(`${path}: empty in en`);
    if (params(a) !== params(b)) out.push(`${path}: params differ (${params(a)} vs ${params(b)})`);
    return;
  }
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return void out.push(`${path}: array length differs`);
    a.forEach((v, i) => walk(v, b[i], `${path}[${i}]`, out));
    return;
  }
  if (a && typeof a === 'object') {
    if (!b || typeof b !== 'object') return void out.push(`${path}: missing in en`);
    const isPlural = 'other' in a;
    const ka = Object.keys(a).sort();
    const kb = Object.keys(b).sort();
    if (!isPlural) {
      for (const k of ka) if (!kb.includes(k)) out.push(`${path}.${k}: missing in en`);
      for (const k of kb) if (!ka.includes(k)) out.push(`${path}.${k}: extra in en`);
      for (const k of ka) if (kb.includes(k)) walk((a as any)[k], (b as any)[k], `${path}.${k}`, out);
    } else {
      // Plural categories differ per language; check each form is non-empty.
      for (const [k, v] of [...Object.entries(a).map(([k, v]) => [`pt.${k}`, v]), ...Object.entries(b).map(([k, v]) => [`en.${k}`, v])])
        if (typeof v !== 'string' || !v.trim()) out.push(`${path}.${k}: empty plural form`);
      if (!('other' in b)) out.push(`${path}: en plural lacks "other"`);
    }
  }
}

describe('i18n catalogs', () => {
  const ptNames = Object.keys(pt).map(nameOf).sort();
  const enNames = Object.keys(en).map(nameOf).sort();

  it('every namespace has both catalogs', () => {
    expect(enNames).toEqual(ptNames);
    expect(ptNames).toContain('common');
  });

  for (const [p, mod] of Object.entries(pt)) {
    const name = nameOf(p);
    it(`${name}: same keys, no empty values`, () => {
      const out: string[] = [];
      const other = Object.entries(en).find(([q]) => nameOf(q) === name)?.[1];
      walk(mod.messages, other?.default, name, out);
      expect(out).toEqual([]);
    });
  }

  it('each accessor is registered under its file name', async () => {
    const src = import.meta.glob<string>(['./catalog/*.ts', '!./catalog/*.en.ts'], { eager: true, query: '?raw', import: 'default' });
    for (const [p, text] of Object.entries(src)) {
      expect(text, p).toContain(`namespace('${nameOf(p)}', messages)`);
    }
  });
});
