// Registers the part-2 structured note views with the pane registry
// (lib/note-views.ts): the kanban board for Obsidian Kanban notes
// (frontmatter `kanban-plugin: board|basic`) and the JSON Canvas view
// for `.canvas` files. Both default over markdown and offer a
// Board/Canvas ⇄ Note/Source switch in the pane header. Imported once
// by main.ts (and by tests that render panes).

import { registerNoteView } from './note-views.ts';
import { noteViewKind } from './note-kind.ts';
import tn from './i18n/catalog/notes.ts';

let done = false;

export function registerStructuredViews(): void {
  if (done) return;
  done = true;
  const load = () => import('../components/StructuredPaneView.svelte').then((m) => m.default);
  registerNoteView({
    id: 'kanban',
    get label() { return tn.views.board; },
    priority: 10,
    match: (n) => noteViewKind({ path: n.path, kind: n.kind, frontmatter: n.frontmatter ?? null }) === 'kanban',
    load,
  });
  registerNoteView({
    id: 'canvas',
    get label() { return tn.views.canvas; },
    priority: 10,
    match: (n) => noteViewKind({ path: n.path, kind: n.kind }) === 'canvas',
    load,
  });
  // SPEC-PROJECTS §4.5: `lumi-view: table` shows the frontmatter of a
  // folder's notes as a table (lazy chunk; Tabela ⇄ Note switch).
  registerNoteView({
    id: 'table',
    get label() { return tn.views.table; },
    priority: 10,
    match: (n) => /\.md$/i.test(n.path) && String(n.frontmatter?.['lumi-view'] ?? '').trim().toLowerCase() === 'table',
    load: () => import('../components/projects/TableViewPane.svelte').then((m) => m.default),
  });
  // Projects v2 (owner 2026-12-03): a project note opens like a file —
  // the project view with its six tabs (Projeto ⇄ Nota switch).
  registerNoteView({
    id: 'project',
    get label() { return tn.views.project; },
    priority: 20,
    match: (n) => /\.md$/i.test(n.path) && lumiKind(n.frontmatter) === 'project',
    load: () => import('../components/projects2/ProjectPaneRouter.svelte').then((m) => m.default),
  });
  // Every issue is a note: its fields as an editable properties header
  // above the body (Issue ⇄ Nota switch).
  registerNoteView({
    id: 'issue',
    get label() { return tn.views.issue; },
    priority: 15,
    match: (n) => /\.md$/i.test(n.path) && lumiKind(n.frontmatter) === 'issue',
    load: () => import('../components/projects2/IssuePaneRouter.svelte').then((m) => m.default),
  });
}

function lumiKind(fm: Record<string, unknown> | null | undefined): string {
  return String(fm?.lumi ?? '').trim().toLowerCase();
}
