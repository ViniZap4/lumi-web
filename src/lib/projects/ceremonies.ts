// Scrum helpers (SPEC-PROJECTS §4, "Scrum helpers"): the default
// ceremony templates shipped in `Modelos/Projeto/` and the notes the
// Projeto view creates from them.
//
// - "Daily" creates (or opens) `<P>/Daily/<AAAA-MM-DD>.md` from
//   `Modelos/Projeto/Daily.md`: the template's placeholders render, and
//   the line `<!-- lumi:daily -->` becomes one section per responsável
//   with the current sprint's issues (Ontem = closed, Hoje = open,
//   Bloqueios = open issues whose card is marked `[!]`/`[?]` or that are
//   past due).
// - "Revisão/Retro" creates `<P>/Revisões/<sprint> Revisão.md` from
//   `Modelos/Projeto/Revisão.md`: `<!-- lumi:sprint-done -->` becomes the
//   sprint's done issues, the retro sections stay for the team.
// - "Planejamento" opens the backlog plan mode; its template is a
//   meeting note the team may create by hand.
//
// The templates use the SPEC-TEMPLATES placeholders lumi renders
// everywhere ({{title}}, {{date}}, {{date:FORMAT}}); {{project}} and
// {{sprint}} are filled here (the issue.create extension uses {{project}}
// too). The client renders before creating the note with `note.create
// {path, text}`, so the result does not depend on the server's template
// support; a missing template falls back to the built-in text below.
//
// Pure (no DOM).

import type { Issue } from './api.ts';

export const TEMPLATE_DIR = 'Modelos/Projeto';

export const DAILY_TEMPLATE = `# Daily {{date:DD/MM/YYYY}} · {{project}}

Sprint: {{sprint}}

<!-- lumi:daily -->

## Anotações

-
`;

export const PLANNING_TEMPLATE = `# Planejamento · {{sprint}}

Data: {{date:DD/MM/YYYY}} · Projeto: {{project}}

## Objetivo do sprint

-

## Capacidade

| Pessoa | Dias | Pontos |
| --- | --- | --- |
|  |  |  |

## Itens selecionados

- [ ]

## Riscos e dependências

-
`;

export const REVIEW_TEMPLATE = `# Revisão e retro · {{sprint}}

Data: {{date:DD/MM/YYYY}} · Projeto: {{project}}

## Entregue

<!-- lumi:sprint-done -->

## O que foi bem

-

## O que melhorar

-

## Ações

- [ ]
`;

/** The default templates, path → text. */
export function defaultTemplates(): Record<string, string> {
  return {
    [`${TEMPLATE_DIR}/Daily.md`]: DAILY_TEMPLATE,
    [`${TEMPLATE_DIR}/Planejamento.md`]: PLANNING_TEMPLATE,
    [`${TEMPLATE_DIR}/Revisão.md`]: REVIEW_TEMPLATE,
  };
}

const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

/** The SPEC-TEMPLATES date format subset that ceremony notes use. */
export function formatDate(iso: string, fmt: string): string {
  const [y, m, d] = [iso.slice(0, 4), iso.slice(5, 7), iso.slice(8, 10)];
  return fmt.replace(/\[([^\]]*)\]|YYYY|YY|MMMM|MM|M|DD|D/g, (tok, lit: string | undefined) => {
    if (lit !== undefined) return lit;
    switch (tok) {
      case 'YYYY':
        return y;
      case 'YY':
        return y.slice(2);
      case 'MMMM':
        return MONTHS[+m - 1] ?? m;
      case 'MM':
        return m;
      case 'M':
        return String(+m);
      case 'DD':
        return d;
      case 'D':
        return String(+d);
    }
    return tok;
  });
}

/** Renders {{title}}, {{date}}, {{date:FMT}}, {{project}}, {{sprint}} in one pass. */
export function renderCeremony(tpl: string, v: { title?: string; date: string; project?: string; sprint?: string }): string {
  return tpl.replace(/\{\{([a-z]+)(?::([^{}\n]*))?\}\}/g, (all, name: string, fmt: string | undefined) => {
    switch (name) {
      case 'title':
        return fmt === undefined ? (v.title ?? '') : all;
      case 'date':
        return fmt ? formatDate(v.date, fmt) : v.date;
      case 'project':
        return fmt === undefined ? (v.project ?? '') : all;
      case 'sprint':
        return fmt === undefined ? (v.sprint ?? '') : all;
    }
    return all;
  });
}

function rel(from: string, to: string): string {
  const a = from.split('/').slice(0, -1);
  const b = to.split('/');
  let i = 0;
  while (i < a.length && i < b.length - 1 && a[i] === b[i]) i++;
  return [...a.slice(i).map(() => '..'), ...b.slice(i)].join('/');
}

/** A markdown link from note `from` to issue `i` (angle brackets: spaces). */
export function issueLink(from: string, i: Issue, style: 'markdown' | 'wiki' = 'markdown'): string {
  const label = i.key ? `${i.key} ${i.title}` : i.title;
  if (style === 'wiki') return `[[${i.path.slice(i.path.lastIndexOf('/') + 1).replace(/\.md$/, '')}]]`;
  return `[${label}](<${rel(from, i.path)}>)`;
}

/** The per-responsável Daily block for the current sprint's issues. */
export function dailyBlock(notePath: string, issues: readonly Issue[], today: string, blocked: ReadonlySet<string> = new Set(), style: 'markdown' | 'wiki' = 'markdown'): string {
  if (!issues.length) return '_Nenhuma issue no sprint atual._';
  const by = new Map<string, Issue[]>();
  for (const i of issues) {
    const who = i.assignee ? '@' + i.assignee : 'Sem responsável';
    by.set(who, [...(by.get(who) ?? []), i]);
  }
  const names = [...by.keys()].sort((a, b) => (a === 'Sem responsável' ? 1 : b === 'Sem responsável' ? -1 : a.localeCompare(b, 'pt-BR')));
  const out: string[] = [];
  for (const who of names) {
    const xs = by.get(who)!;
    const done = xs.filter((i) => i.done);
    const open = xs.filter((i) => !i.done);
    const stuck = open.filter((i) => blocked.has(i.path) || (i.due && i.due < today));
    out.push(`## ${who}`, '', '### Ontem', '');
    out.push(...(done.length ? done.map((i) => `- [x] ${issueLink(notePath, i, style)}`) : ['- ']));
    out.push('', '### Hoje', '');
    out.push(...(open.length ? open.map((i) => `- [ ] ${issueLink(notePath, i, style)}${i.lane ? ` · ${i.lane}` : ''}`) : ['- ']));
    out.push('', '### Bloqueios', '');
    out.push(...(stuck.length ? stuck.map((i) => `- [!] ${issueLink(notePath, i, style)}${i.due && i.due < today ? ` · prazo ${i.due}` : ''}`) : ['- ']));
    out.push('');
  }
  return out.join('\n').trimEnd();
}

/** The sprint review's "Entregue" list. */
export function doneBlock(notePath: string, issues: readonly Issue[], style: 'markdown' | 'wiki' = 'markdown'): string {
  const done = issues.filter((i) => i.done);
  if (!done.length) return '_Nada concluído neste sprint._';
  const total = done.reduce((a, i) => a + (i.est ?? 0), 0);
  return [...done.map((i) => `- [x] ${issueLink(notePath, i, style)} · ${i.est}`), '', `Total entregue: ${Math.round(total * 100) / 100}`].join('\n');
}

/** Replaces a marker line (or appends the block when the template lacks it). */
export function fillMarker(text: string, marker: string, block: string): string {
  const line = `<!-- ${marker} -->`;
  if (text.includes(line)) return text.replace(line, block);
  return text.trimEnd() + '\n\n' + block + '\n';
}
