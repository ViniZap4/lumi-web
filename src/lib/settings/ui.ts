// The S2 screen contract (SPEC-SETTINGS §7.1 search, §7.8 deep links): a
// port of lumi-spec go/settings/ui.go held to vectors/settings/{search,
// deeplink}.cases.json (ui.vectors.test.ts). Pure: no DOM, no storage.

import { SERVER_LOCKED } from '../fixed-server.ts';
import type { SettingRow } from './types.ts';

export type Lang = 'pt-BR' | 'en';
export type Platform = '' | 'web' | 'apple' | 'tui';

export interface MetaRow {
  id: string;
  section: string;
  label: Record<Lang, string>;
  help: Record<Lang, string>;
}
export interface SettingsMeta {
  /** Section ids in taxonomy order (SPEC-SETTINGS §2). */
  sections: string[];
  rows: MetaRow[];
}

/** A registry row with its screen metadata. */
export interface UIRow extends MetaRow {
  platforms: string[];
  row: SettingRow;
}
export interface UIRegistry {
  sections: string[];
  rows: UIRow[];
  byId: Map<string, UIRow>;
}

export function buildUI(rows: readonly SettingRow[], meta: SettingsMeta): UIRegistry {
  const m = new Map(meta.rows.map((r) => [r.id, r]));
  const out: UIRow[] = [];
  for (const row of rows) {
    const mr = m.get(row.id);
    if (mr) out.push({ ...mr, platforms: row.platforms, row });
  }
  return { sections: meta.sections, rows: out, byId: new Map(out.map((r) => [r.id, r])) };
}

/** The taxonomy labels of SPEC-SETTINGS §2. */
export const SECTION_LABELS: Record<string, Record<Lang, string>> = {
  general: { 'pt-BR': 'Geral', en: 'General' },
  appearance: { 'pt-BR': 'Aparência', en: 'Appearance' },
  editor: { 'pt-BR': 'Editor', en: 'Editor' },
  keyboard: { 'pt-BR': 'Teclado', en: 'Keyboard' },
  books: { 'pt-BR': 'Livros', en: 'Books' },
  accounts: SERVER_LOCKED ? { 'pt-BR': 'Contas', en: 'Accounts' } : { 'pt-BR': 'Contas e servidores', en: 'Accounts & servers' },
  ai: { 'pt-BR': 'IA', en: 'AI' },
  sync: { 'pt-BR': 'Sincronização', en: 'Sync' },
  privacy: { 'pt-BR': 'Privacidade', en: 'Privacy' },
  about: { 'pt-BR': 'Sobre', en: 'About' },
};

/** Lower case, Latin accents removed, whitespace collapsed (same as the Go Fold). */
export function fold(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .split(/\s+/)
    .filter(Boolean)
    .join(' ');
}

function onPlatform(r: UIRow, p: Platform): boolean {
  return p === '' || r.platforms.length === 0 || r.platforms.includes(p);
}

function sectionVisible(reg: UIRegistry, sec: string, p: Platform): boolean {
  return reg.rows.some((r) => r.section === sec && onPlatform(r, p));
}

function allIn(words: string[], hay: string): boolean {
  return words.every((w) => hay.includes(w));
}

/**
 * Ids matching `query`, in display order: section (taxonomy order), tier,
 * registry order. Tier 0 substring of label or id; 1 every word in
 * label+id; 2 every word in label+id+help. Empty query = every row.
 */
export function search(reg: UIRegistry, query: string, lang: Lang, platform: Platform = ''): string[] {
  const q = fold(query);
  const words = q ? q.split(' ') : [];
  const secIdx = (s: string) => {
    const i = reg.sections.indexOf(s);
    return i < 0 ? reg.sections.length : i;
  };
  const hits: { id: string; sec: number; tier: number; idx: number }[] = [];
  reg.rows.forEach((r, idx) => {
    if (!onPlatform(r, platform)) return;
    const label = fold(r.label[lang] ?? '');
    const id = fold(r.id);
    const help = fold(r.help[lang] ?? '');
    let tier = 0;
    if (q) {
      const head = `${label} ${id}`;
      if (label.includes(q) || id.includes(q)) tier = 0;
      else if (allIn(words, head)) tier = 1;
      else if (allIn(words, `${head} ${help}`)) tier = 2;
      else return;
    }
    hits.push({ id: r.id, sec: secIdx(r.section), tier, idx });
  });
  hits.sort((a, b) => a.sec - b.sec || a.tier - b.tier || a.idx - b.idx);
  return hits.map((h) => h.id);
}

export interface Link {
  target: 'root' | 'section' | 'row' | 'invalid';
  section?: string;
  id?: string;
  notice?: 'unknown-setting';
}

const ARG_RE = /^[\p{L}\p{N} .\-]{1,64}$/u;

/** §7.8: resolves `:settings [arg]`, `lumi://settings[/arg]` or `#/settings[/arg]`. */
export function resolveLink(reg: UIRegistry, input: string, platform: Platform = ''): Link {
  let arg: string;
  if (input.startsWith(':settings') && (input.length === 9 || input[9] === ' ')) {
    arg = input.slice(9).trim();
  } else if (input.startsWith('lumi://')) {
    if (input.includes('#') || input.includes('?')) return { target: 'invalid' };
    let u: URL;
    try {
      u = new URL(input);
    } catch {
      return { target: 'invalid' };
    }
    if (u.protocol !== 'lumi:' || u.hostname !== 'settings' || u.username || u.password || u.port) return { target: 'invalid' };
    const p = u.pathname.replace(/^\//, '');
    if (p.includes('/')) return { target: 'invalid' };
    try {
      arg = decodeURIComponent(p);
    } catch {
      return { target: 'invalid' };
    }
  } else if (input === '#/settings' || input.startsWith('#/settings/')) {
    const p = input.slice('#/settings'.length).replace(/^\//, '');
    if (p.includes('/')) return { target: 'invalid' };
    try {
      arg = decodeURIComponent(p);
    } catch {
      return { target: 'invalid' };
    }
  } else return { target: 'invalid' };

  if (arg === '') return { target: 'root' };
  if (!ARG_RE.test(arg)) return { target: 'invalid' };
  const a = fold(arg);
  // 1. exact row id
  const exact = reg.byId.get(a);
  if (exact && onPlatform(exact, platform)) return { target: 'row', section: exact.section, id: exact.id };
  // 2. section id or label (either language)
  for (const sec of reg.sections) {
    const l = SECTION_LABELS[sec];
    if (a === sec || (l && (a === fold(l['pt-BR']) || a === fold(l.en)))) {
      if (sectionVisible(reg, sec, platform)) return { target: 'section', section: sec };
      return { target: 'root', notice: 'unknown-setting' };
    }
  }
  // 3. a unique id suffix after a dot
  const suffix = reg.rows.filter((r) => onPlatform(r, platform) && r.id.endsWith(`.${a}`));
  if (suffix.length === 1) return { target: 'row', section: suffix[0]!.section, id: suffix[0]!.id };
  // 4. unknown: the section named by the id's prefix, else the root
  const dot = a.indexOf('.');
  if (dot > 0) {
    const pre = a.slice(0, dot);
    if (pre in SECTION_LABELS && sectionVisible(reg, pre, platform)) return { target: 'section', section: pre, notice: 'unknown-setting' };
  }
  return { target: 'root', notice: 'unknown-setting' };
}
