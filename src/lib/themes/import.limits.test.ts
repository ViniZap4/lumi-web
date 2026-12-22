// SPEC-THEMES §9.1, the reader's limits: also gated by the shared vectors
// (file.vectors.test.ts), here with the shapes a hostile file would take.

import { describe, expect, it } from 'vitest';
import { importTheme } from './import.ts';

const COLOURS = "[colors.primary]\nbackground = '#131315'\nforeground = '#e6e4df'\n";
const toml = (more: string) => importTheme(COLOURS + more, 'a.toml').error?.code;
const yaml = (more: string) => importTheme("colors:\n  primary:\n    background: '#131315'\n    foreground: '#e6e4df'\n" + more, 'a.yml').error?.code;
const colour = (name: string) => `<key>${name}</key><dict>${['Red', 'Green', 'Blue'].map((c) => `<key>${c} Component</key><real>${name[0] === 'B' ? 0 : 1}</real>`).join('')}</dict>`;
const iterm = (doctype: string) => importTheme(`<?xml version="1.0"?>${doctype}<plist><dict>${colour('Background Color')}${colour('Foreground Color')}</dict></plist>`, 'a.itermcolors').error?.code;

describe('keys and paths', () => {
  it('256 bytes are read and 257 refuse the file, wherever the key is', () => {
    const k = 'k'.repeat(249); // window. + 249 = 256
    expect(toml(`[window]\n${k} = 1\n`)).toBeUndefined();
    expect(toml(`[window]\n${k}k = 1\n`)).toBe('import_invalid');
    expect(toml(`[[window]]\n${k} = 1\n`)).toBeUndefined();
    expect(toml(`[[window]]\n${k}k = 1\n`)).toBe('import_invalid');
    expect(toml(`window = { ${k}k = 1 }\n`)).toBe('import_invalid');
    expect(toml(`[${'k'.repeat(257)}]\n`)).toBe('import_invalid');
    expect(yaml(`window:\n  ${k}: 1\n`)).toBeUndefined();
    expect(yaml(`window:\n  ${k}k: 1\n`)).toBe('import_invalid');
    expect(yaml(`${'k'.repeat(257)}:\n`)).toBe('import_invalid');
  });

  it('bytes count, not characters', () => {
    expect(toml(`["${'é'.repeat(128)}"]\n`)).toBeUndefined();
    expect(toml(`["${'é'.repeat(128)}k"]\n`)).toBe('import_invalid');
  });

  it('a repeated key refuses the file only when lumi reads it', () => {
    expect(toml("[window]\ntitle = 'a'\ntitle = 'b'\n[[keys]]\nkey = 'A'\n[[keys]]\nkey = 'B'\n")).toBeUndefined();
    expect(yaml("window:\n  title: 'a'\n  title: 'b'\n")).toBeUndefined();
    expect(toml("background = '#000000'\n")).toBe('import_invalid');
  });
});

describe('DOCTYPE', () => {
  it('any character inside quotes; no subset outside them', () => {
    expect(iterm('<!DOCTYPE plist PUBLIC "a > b [c]" \'d > "e [f]\'>')).toBeUndefined();
    expect(iterm('<!doctype plist>')).toBeUndefined();
    for (const d of ['<!DOCTYPE plist [ ]>', '<!DOCTYPE plist PUBLIC "a > b" "c" [<!ELEMENT plist ANY>]>', '<!DOCTYPE plist "a>', '<!DOCTYPE plist', '<!ELEMENT plist ANY>', '<!DOCTYPE plist "[<!ENTITY a>">'])
      expect(iterm(d), d).toBe('import_invalid');
  });
});
