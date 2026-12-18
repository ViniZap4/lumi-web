// Lint: no new hard-coded pt-BR copy in .svelte files (i18n, 2026-12-04).
//
// How it works (a heuristic, not a parser):
//   1. Read every src/**/*.svelte as text; drop <style> blocks, HTML
//      comments, and JS comments inside <script>.
//   2. In the markup, collect text between tags (`>text<`) and quoted
//      attribute values; in <script> and in `{…}` expressions, collect
//      single/double-quoted and template string literals.
//   3. Flag a string when it looks Portuguese: it has a pt diacritic
//      (ã õ ç á é í ó ú â ê ô à) or one of a few very common pt words
//      (não, nota, livro, abrir, …) as a whole word.
// Strings that are data, not copy (a regex of accented letters, a
// sample note), go in ALLOW below as `file: substring`. Copy belongs in
// src/lib/i18n/catalog/<ns>.ts (+ .en.ts); see core.svelte.ts.
import { describe, it, expect } from 'vitest';

const files = import.meta.glob<string>('/src/**/*.svelte', { eager: true, query: '?raw', import: 'default' });

/** Known non-copy strings: `path` → substrings that may stay. */
const ALLOW: Record<string, readonly string[]> = {
  // Book settings: an example address as the email-hint placeholder.
  '/src/components/vault-settings/InvitesTab.svelte': ['alice@example.com'],
  // Início: leader keys (␣da), a test id and the palette's bilingual
  // search keywords (`group`), not copy.
  '/src/views/HomeView.svelte': ['␣da', 'home-no-books', 'daily diário nota do dia today hoje', 'datas calendário mês semana', 'create nova nota', 'daily diário hoje', 'livro book abrir open', 'recentes filtro livro filter', 'livros books contas accounts sair gerenciar', 'livro book criar create', 'conta account servidor server entrar login', 'settings ajustes preferências', 'livro book ligar link servidor server', 'contas accounts servidores servers'],
  // Projects: SVG `dy` lengths (`em`) and computed-state values from
  // project.status ('concluído'), compared, never shown.
  '/src/components/projects/BurndownChart.svelte': ['0.32em', '-0.5em'],
  '/src/components/projects/VelocityChart.svelte': ['0.32em'],
  '/src/components/projects/ProjectHome.svelte': ['concluído'],
  '/src/components/projects/RoadmapView.svelte': ['concluído'],
  // Issue links: the referrer policy value (`no` reads as pt-BR), never shown.
  '/src/components/projects2/IssueLinks.svelte': ['no-referrer'],
  // Quadro vivo: a flowResolve reason code, compared, never shown.
  '/src/components/projects2/ProjectPaneView2.svelte': ['no_forward'],
};

const PT_CHARS = /[ãõçáéíóúâêôàÃÕÇÁÉÍÓÚÂÊÔÀ]/;
const PT_WORDS = /(?:^|[^\p{L}])(não|nenhum|nenhuma|nota|notas|livro|livros|abrir|fechar|salvar|apagar|cancelar|entrar|sair|pasta|conta|contas|novo|nova|sem|para|com|uma|do|da|dos|das|ao|no|na|em)(?=$|[^\p{L}])/iu;

export function looksPortuguese(s: string): boolean {
  const t = s.trim();
  if (!t || !/\p{L}{2}/u.test(t)) return false;
  return PT_CHARS.test(t) || PT_WORDS.test(t);
}

function stripJsComments(js: string): string {
  // Good enough for our sources: drop /* … */ and `// …` that does not
  // follow a `:` (URLs) — strings with `//` inside are rare in UI code.
  return js.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
}

function literals(js: string): string[] {
  const out: string[] = [];
  const re = /'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g;
  for (const m of js.matchAll(re)) out.push(m[1] ?? m[2] ?? (m[3] ?? '').replace(/\$\{[^}]*\}/g, ' '));
  return out;
}

export function findCopy(src: string): string[] {
  const out: string[] = [];
  let s = src.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<!--[\s\S]*?-->/g, '');
  s = s.replace(/<script[^>]*>([\s\S]*?)<\/script>/g, (_, js: string) => {
    out.push(...literals(stripJsComments(js)));
    return '';
  });
  // Expressions in markup: their string literals.
  s = s.replace(/\{([^{}]*)\}/g, (_, js: string) => {
    out.push(...literals(js));
    return ' ';
  });
  for (const m of s.matchAll(/>([^<>]+)</g)) out.push(m[1]);
  for (const m of s.matchAll(/\s[\w:-]+="([^"]*)"/g)) out.push(m[1]);
  return out.map((x) => x.replace(/\s+/g, ' ').trim()).filter(looksPortuguese);
}

describe('no hard-coded pt-BR copy in .svelte', () => {
  it('the heuristic flags copy, not code', () => {
    expect(findCopy('<p>Nenhuma nota</p>')).toEqual(['Nenhuma nota']);
    expect(findCopy('<button title="Fechar">x</button>')).toEqual(['Fechar']);
    expect(findCopy("<script>const a = 'Sincronização';</script>")).toEqual(['Sincronização']);
    expect(findCopy('<p>{t.empty}</p><button class="ui-btn sm">{tc.action.close}</button>')).toEqual([]);
    expect(findCopy('<script>// não é copy\nconst x = 1;</script>')).toEqual([]);
  });

  it('every .svelte file reads its copy from the catalogs', () => {
    const offenders: string[] = [];
    for (const [path, src] of Object.entries(files)) {
      const allow = ALLOW[path] ?? [];
      for (const s of findCopy(src)) if (!allow.some((a) => s.includes(a))) offenders.push(`${path}: ${s.slice(0, 80)}`);
    }
    expect(offenders).toEqual([]);
  });
});
