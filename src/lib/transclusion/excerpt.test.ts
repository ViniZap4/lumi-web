import { describe, expect, it } from 'vitest';
import { embedExcerpt, withoutTitle } from './excerpt.ts';

describe('compact embed excerpt (SPEC-QUADRO-VIVO §11)', () => {
  it('drops the title line', () => {
    expect(withoutTitle('# LUMI-137 Explorador\n\nTexto')).toBe('Texto');
    expect(withoutTitle('Texto\n# Não')).toBe('Texto\n# Não');
  });
  it('is the first prose as plain text', () => {
    const md = '# LUMI-137 Explorador do Mac\n\n## Contexto\n\nA coluna do meio fica **vazia** ao navegar entre [[Pastas|pastas]]; os filhos aparecem deslocados.\n\n- [ ] reproduzir 📅 2026-12-01\n\n```\ncode\n```\n';
    expect(embedExcerpt(md)).toBe('A coluna do meio fica vazia ao navegar entre pastas; os filhos aparecem deslocados.');
  });
  it('takes list items and caps the length', () => {
    expect(embedExcerpt('- [ ] um\n- dois')).toBe('um dois');
    const long = embedExcerpt('x'.repeat(400), 50);
    expect(long.length).toBe(50);
    expect(long.endsWith('…')).toBe(true);
  });
});
