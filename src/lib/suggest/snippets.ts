// `/` snippets (SPEC-PARTE2 §13, suggestions v2): `/tab` at line start
// offers a table, `/hoje` anywhere today's date. Pure; the table and
// the rules are pinned in spec/vectors/suggest (README + cases.json).

export interface Snippet {
  keyword: string;
  label: string;
  aliases: readonly string[];
  /** `$0` = caret; `{{date}}` / `{{time}}` = local clock. */
  body: string;
  /** Offered only when the `/` is at line start. */
  lineStart: boolean;
}

export const SNIPPETS: readonly Snippet[] = [
  { keyword: 'table', label: 'Tabela', aliases: ['tabela', 'grid'], body: '| Coluna 1 | Coluna 2 |\n| -------- | -------- |\n| $0         |          |', lineStart: true },
  { keyword: 'callout', label: 'Callout', aliases: ['destaque', 'admonition'], body: '> [!note] $0', lineStart: true },
  { keyword: 'code', label: 'Bloco de código', aliases: ['codigo', 'bloco', 'fence'], body: '```$0\n\n```', lineStart: true },
  { keyword: 'task', label: 'Tarefa', aliases: ['tarefa', 'todo', 'checkbox'], body: '- [ ] $0', lineStart: true },
  { keyword: 'heading1', label: 'Título 1', aliases: ['h1'], body: '# $0', lineStart: true },
  { keyword: 'heading2', label: 'Título 2', aliases: ['h2'], body: '## $0', lineStart: true },
  { keyword: 'heading3', label: 'Título 3', aliases: ['h3'], body: '### $0', lineStart: true },
  { keyword: 'quote', label: 'Citação', aliases: ['citacao', 'blockquote'], body: '> $0', lineStart: true },
  { keyword: 'divider', label: 'Divisor', aliases: ['hr', 'linha', 'separador'], body: '---\n$0', lineStart: true },
  { keyword: 'link', label: 'Link', aliases: [], body: '[$0]()', lineStart: false },
  { keyword: 'wikilink', label: 'Link para nota', aliases: ['nota', 'wiki'], body: '[[$0', lineStart: false },
  { keyword: 'image', label: 'Imagem / embed', aliases: ['imagem', 'embed', 'midia'], body: '![[$0', lineStart: false },
  { keyword: 'date', label: 'Data de hoje', aliases: ['data', 'hoje', 'today'], body: '{{date}}', lineStart: false },
  { keyword: 'time', label: 'Hora', aliases: ['hora'], body: '{{time}}', lineStart: false },
  { keyword: 'now', label: 'Data e hora', aliases: ['agora', 'datetime'], body: '{{date}} {{time}}', lineStart: false },
  { keyword: 'math', label: 'Bloco de matemática', aliases: ['matematica', 'latex', 'formula'], body: '$$\n$0\n$$', lineStart: true },
  { keyword: 'mermaid', label: 'Diagrama mermaid', aliases: ['diagrama'], body: '```mermaid\n$0\n```', lineStart: true },
  { keyword: 'footnote', label: 'Nota de rodapé', aliases: ['rodape'], body: '[^$0]', lineStart: false },
];

/** Snippets whose accept hands over to another provider. */
export const REOPEN = new Set(['wikilink', 'image']);

// A bare `/` opens the whole menu (owner report 2026-12-02 #12: typing
// `/` in INSERT must show the snippets); letters after it filter.
export const SNIPPET_TRIGGER = /(^|\s)\/(\p{L}[\p{L}\p{M}\p{N}]*)?$/u;
const LINE_START = /^([ \t]*)((?:>[ \t]?)*)([ \t]*)((?:[-*+]|\d{1,9}[.)])[ \t]+(?:\[[ xX]\][ \t]+)?)?$/;
const WORD_CHAR = /^[\p{L}\p{M}\p{N}]/u;

export const fold = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export interface SnippetMatch {
  /** Line offsets of `/query`. */
  from: number;
  to: number;
  atLineStart: boolean;
  /** Prefix for continuation lines ('' off line start). */
  cont: string;
  /** The list marker ends the prefix (no task box). */
  afterMarker: boolean;
  hasBox: boolean;
  items: Snippet[];
}

function isSubsequence(q: string, s: string): boolean {
  let i = 0;
  for (let j = 0; j < s.length && i < q.length; j++) if (s[j] === q[i]) i++;
  return i === q.length;
}

function tier(q: string, s: Snippet): number {
  const keys = [s.keyword, fold(s.label), ...s.aliases];
  if (keys.some((k) => k.startsWith(q))) return 0;
  if (keys.some((k) => k.includes(q))) return 1;
  if (keys.some((k) => isSubsequence(q, k))) return 2;
  return -1;
}

/** Match the snippet trigger in `before` (null: no trigger or no item). */
export function matchSnippets(before: string, after: string, table: readonly Snippet[] = SNIPPETS): SnippetMatch | null {
  const m = SNIPPET_TRIGGER.exec(before);
  if (!m || WORD_CHAR.test(after)) return null;
  const query = m[2] ?? '';
  const from = before.length - query.length - 1;
  const ls = LINE_START.exec(before.slice(0, from));
  const marker = ls?.[4] ?? '';
  const hasBox = /\[[ xX]\]/.test(marker);
  const cont = ls ? ls[1] + ls[2] + ls[3] + ' '.repeat(marker.length) : '';
  const q = fold(query);
  const scored: Array<{ s: Snippet; t: number; i: number }> = [];
  table.forEach((s, i) => {
    if (s.lineStart && !ls) return;
    if (s.keyword === 'task' && hasBox) return;
    const t = tier(q, s);
    if (t >= 0) scored.push({ s, t, i });
  });
  if (!scored.length) return null;
  scored.sort((a, b) => a.t - b.t || a.i - b.i);
  return { from, to: before.length, atLineStart: !!ls, cont, afterMarker: !!marker && !hasBox, hasBox, items: scored.map((x) => x.s) };
}

const pad = (n: number) => String(n).padStart(2, '0');
export const localDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const localTime = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** The text a snippet inserts and the caret offset in it. */
export function expandSnippet(s: Snippet, m: Pick<SnippetMatch, 'cont' | 'afterMarker'>, now: Date): { insert: string; caret: number } {
  let body = s.keyword === 'task' && m.afterMarker ? '[ ] $0' : s.body;
  body = body.replace(/\{\{date\}\}/g, localDate(now)).replace(/\{\{time\}\}/g, localTime(now));
  const lines = body.split('\n');
  for (let k = 1; k < lines.length; k++) {
    const l = lines[k];
    lines[k] = l === '' ? m.cont.replace(/[ \t]+$/, '') : m.cont + l;
  }
  const text = lines.join('\n');
  const at = text.indexOf('$0');
  return at < 0 ? { insert: text, caret: text.length } : { insert: text.slice(0, at) + text.slice(at + 2), caret: at };
}
