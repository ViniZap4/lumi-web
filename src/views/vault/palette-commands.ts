// The command palette's commands for the book shell. Called inside a
// `$derived` (CommandController.paletteCommands), so every state read
// here is tracked and the list follows the workspace.

import { notes } from '../../lib/notes.svelte.ts';
import { books } from '../../lib/books.svelte.ts';
import { uiState } from '../../lib/uistate.svelte.ts';
import { editorSettings } from '../../lib/editor-settings.svelte.ts';
import { structuredFocus } from '../../lib/structured-mode.svelte.ts';
import { zen } from '../../lib/zen.svelte.ts';
import type { PaletteCommand } from '../../lib/palette.ts';
import type { Workspace } from './workspace.svelte.ts';

/** Palette → the focused canvas: replay a zoom key on its root (the
 *  canvas keymap is the one place that owns zoom keys). */
function canvasKey(key: string): void {
  const root = [...document.querySelectorAll<HTMLElement>('[data-testid=canvas-view]')].pop();
  if (!root) return;
  root.focus({ preventScroll: true });
  root.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

/** Canvas / board modes (SPEC-PARTE2 §5a) for the view that had the keyboard. */
function structuredCommands(): PaletteCommand[] {
  const last = structuredFocus.last;
  if (!last) return [];
  const name = last.kind === 'canvas' ? 'Canvas' : 'Board';
  return [
    { id: 'structuredRead', title: `${name}: Reading mode`, keys: 'Esc', group: 'mode view read only canvas board kanban', run: () => structuredFocus.last?.set('read') },
    { id: 'structuredEdit', title: `${name}: Edit mode`, keys: 'e', group: 'mode edit canvas board kanban', run: () => structuredFocus.last?.set('edit') },
    ...(last.kind === 'canvas'
      ? [
          { id: 'canvasZoomIn', title: 'Canvas: Zoom in', keys: '+ zi ⌘+', group: 'canvas zoom in bigger magnify', run: () => canvasKey('+') },
          { id: 'canvasZoomOut', title: 'Canvas: Zoom out', keys: '_ zo ⌘-', group: 'canvas zoom out smaller', run: () => canvasKey('_') },
          { id: 'canvasFit', title: 'Canvas: Fit', keys: '0 zf', group: 'canvas zoom fit all overview', run: () => canvasKey('0') },
        ]
      : []),
    ...(last.source ? [{ id: 'structuredSource', title: `${name}: Source`, group: 'mode source json markdown raw canvas board kanban', run: () => structuredFocus.last?.source?.() }] : []),
  ];
}

export function paletteCommands(ws: Workspace): PaletteCommand[] {
  const ex = ws.explorer;
  const pn = ws.panes;
  const ed = ws.edit;
  const s = editorSettings.value;
  return [
    ...structuredCommands(),
    { id: 'explorer', title: 'Open explorer', keys: '-', group: 'files browse yazi floating overlay open navigate', run: () => ex.open() },
    { id: 'books', title: 'Trocar de livro…', keys: 'gb', group: 'livros trocar de livro navigate books switch vault accounts contas', run: ex.openBooks },
    { id: 'root', title: 'Explorer at book root', keys: 'gh', group: 'navigate home files', run: () => ex.open({ root: true }) },
    { id: 'filter', title: 'Filter a folder…', keys: '- /', group: 'search files explorer', run: () => ex.open({ initial: 'filter' }) },
    { id: 'new', title: 'New note…', keys: 'a ␣nn', leader: 'nn', group: 'create file nova nota', run: ex.beginCreate },
    { id: 'new-canvas', title: 'New canvas…', keys: 'a name.canvas ␣nc', leader: 'nc', group: 'create canvas json novo', run: ex.beginCreateCanvas },
    { id: 'new-board', title: 'Novo quadro (kanban)…', keys: '␣nk', leader: 'nk', group: 'create new board kanban obsidian lanes cards novo', run: ex.beginCreateBoard },
    { id: 'home', title: 'Início', keys: '␣gh :inicio', leader: 'gh', group: 'inicio início home começo hoje recentes livros books start', run: () => books.openHome() },
    // Calendar / agenda redesign (2026-12-03): app views in the active
    // pane (:v… = beside it, in a split).
    { id: 'agenda', title: 'Agenda', keys: '␣da :agenda', leader: 'da', group: 'datas dates agenda tarefas prazos due vencendo atrasadas hoje semana', run: () => ws.openApp('agenda') },
    { id: 'agenda-split', title: 'Agenda ao lado', keys: ':vagenda', group: 'datas dates agenda split dividir lado', run: () => ws.openApp('agenda', { split: true }) },
    { id: 'calendar', title: 'Calendário', keys: '␣dc :calendario', leader: 'dc', group: 'datas dates calendar calendário mês semana dia month week day', run: () => ws.openApp('calendar') },
    { id: 'calendar-split', title: 'Calendário ao lado', keys: ':vcalendario', group: 'datas dates calendar calendário split dividir lado', run: () => ws.openApp('calendar', { split: true }) },
    { id: 'today', title: 'Hoje (nota do dia)', keys: '␣dh ␣nd :hoje', leader: 'dh', group: 'daily diário nota do dia today hoje journal', run: () => void ws.openToday() },
    { id: 'calendar-settings', title: 'Ajustes do calendário (nota do dia, assinaturas)', group: 'calendário calendar ics webcal assinar subscribe daily diário fuso timezone modelo template', run: () => { ws.settingsTab = 'calendar'; ws.showSettings = true; } },
    { id: 'task-statuses-settings', title: 'Marcações de tarefa (status do livro)', group: 'tarefas tasks status marcações checkbox [ ] [x] [/] [-] [!] [?] importante cancelado andamento', run: () => { ws.settingsTab = 'tasks'; ws.showSettings = true; } },
    { id: 'new-daily', title: 'Nova nota do dia', keys: '␣nd', leader: 'nd', group: 'daily diário nota do dia today hoje create', run: () => void ws.openToday() },
    // SPEC-PROJECTS v2: Space P … opens the project NOTE at a tab in the
    // active pane; Space P o … opens it beside (a split).
    { id: 'project-home', title: 'Projeto', keys: '␣Pp :projeto', leader: 'Pp', group: 'projeto project scrum sprint marcos milestones épicos epics issues gerenciar', run: () => void ws.openProject('home') },
    { id: 'project-home-split', title: 'Projeto (ao lado)', keys: '␣Pop', leader: 'Pop', group: 'projeto project scrum sprint marcos milestones épicos epics issues gerenciar split lado', run: () => void ws.openProject('home', { split: true }) },
    { id: 'project-backlog', title: 'Projeto: Backlog', keys: '␣Pb :backlog', leader: 'Pb', group: 'projeto backlog scrum cartões cards', run: () => void ws.openProject('backlog') },
    { id: 'project-backlog-split', title: 'Projeto: Backlog (ao lado)', keys: '␣Pob', leader: 'Pob', group: 'projeto backlog scrum cartões cards split lado', run: () => void ws.openProject('backlog', { split: true }) },
    { id: 'project-sprint', title: 'Projeto: Sprint atual', keys: '␣Ps :sprint', leader: 'Ps', group: 'projeto sprint atual burndown capacidade fechar scrum', run: () => void ws.openProject('sprint') },
    { id: 'project-sprint-split', title: 'Projeto: Sprint atual (ao lado)', keys: '␣Pos', leader: 'Pos', group: 'projeto sprint atual burndown capacidade fechar scrum split lado', run: () => void ws.openProject('sprint', { split: true }) },
    { id: 'project-roadmap', title: 'Projeto: Roadmap', keys: '␣Pr :roadmap', leader: 'Pr', group: 'projeto roadmap linha do tempo timeline marcos épicos gantt', run: () => void ws.openProject('roadmap') },
    { id: 'project-roadmap-split', title: 'Projeto: Roadmap (ao lado)', keys: '␣Por', leader: 'Por', group: 'projeto roadmap linha do tempo timeline marcos épicos gantt split lado', run: () => void ws.openProject('roadmap', { split: true }) },
    { id: 'project-issues', title: 'Projeto: Issues', keys: '␣Pi :issues', leader: 'Pi', group: 'projeto issues tabela table tarefas filtro agrupar', run: () => void ws.openProject('issues') },
    { id: 'project-issues-split', title: 'Projeto: Issues (ao lado)', keys: '␣Poi', leader: 'Poi', group: 'projeto issues tabela table tarefas filtro agrupar split lado', run: () => void ws.openProject('issues', { split: true }) },
    { id: 'project-reports', title: 'Projeto: Relatórios', keys: '␣Pg :relatorios', leader: 'Pg', group: 'projeto relatórios reports velocidade velocity burndown burnup gráficos charts', run: () => void ws.openProject('reports') },
    { id: 'project-reports-split', title: 'Projeto: Relatórios (ao lado)', keys: '␣Pog', leader: 'Pog', group: 'projeto relatórios reports velocidade velocity burndown burnup gráficos charts split lado', run: () => void ws.openProject('reports', { split: true }) },
    { id: 'project-plan', title: 'Projeto: Planejar sprint', keys: '␣Pl :plan', leader: 'Pl', group: 'projeto planejar planejamento sprint planning capacidade backlog scrum', run: () => void ws.openProject('backlog', { plan: true }) },
    ...(ws.readOnlyBook
      ? []
      : [
          { id: 'new-project', title: 'Novo projeto…', keys: '␣np', leader: 'np', group: 'projeto project criar create scrum novo', run: () => void ws.createInProject('project') },
          { id: 'new-sprint', title: 'Novo sprint…', keys: '␣ns', leader: 'ns', group: 'projeto sprint criar create novo scrum', run: () => void ws.createInProject('sprint') },
          { id: 'new-milestone', title: 'Novo marco…', keys: '␣nm', leader: 'nm', group: 'projeto marco milestone criar create novo', run: () => void ws.createInProject('milestone') },
          { id: 'new-epic', title: 'Novo épico…', keys: '␣ne', leader: 'ne', group: 'projeto épico epic criar create novo', run: () => void ws.createInProject('epic') },
          { id: 'new-issue', title: 'Nova issue…', keys: '␣ni', leader: 'ni', group: 'projeto issue tarefa criar create nova', run: () => void ws.createInProject('issue') },
        ]),
    ...(ws.readOnlyBook
      ? []
      : [{ id: 'new-from-template', title: 'Nova nota a partir de modelo…', keys: '␣nt', leader: 'nt', group: 'modelo template criar create nova nota new obsidian templates', run: () => ws.templates.beginNew() }]),
    { id: 'new-folder', title: 'New folder…', keys: 'a dir/', group: 'create directory', run: ex.beginNewFolder },
    ...(ws.pane === 'note'
      ? [
          { id: 'rename', title: 'Rename / move note…', keys: 'r', group: 'file', run: ex.beginRename },
          { id: 'delete', title: 'Delete note…', keys: '- d', group: 'file remove', run: ex.beginDelete },
          { id: 'close-note', title: 'Close note', keys: 'q', group: 'home book', run: () => ws.closeNote() },
          ...(ws.readOnlyBook ? [] : [{ id: 'links-convert-note', title: 'Converter wikilinks em links markdown (nota)', keys: ':links convert', group: 'links wikilink markdown converter explicit caminho obsidian', run: () => void ws.links.convert('note') }]),
        ]
      : []),
    ...(ws.readOnlyBook ? [] : [{ id: 'links-convert-book', title: 'Converter wikilinks em links markdown (livro todo)', keys: ':links convert book', group: 'links wikilink markdown converter explicit caminho obsidian livro book all', run: () => void ws.links.convert('book') }]),
    { id: 'edit', title: ed.mode ? 'Reading view' : 'Edit note', keys: '⌘E', group: 'editor', run: () => { if (ed.mode) ed.exit(); else { const t = ws.noteUnderFocus(); if (t) void ed.editNote(t); } } },
    { id: 'live', title: s.editMode === 'live' ? 'Switch to Source mode' : 'Switch to Live Preview', keys: '⌘⇧E', group: 'editor', run: () => editorSettings.toggleEditMode() },
    ...(ed.mode
      ? [
          ...(ws.readOnlyBook
            ? []
            : [
                { id: 'insert-template', title: 'Inserir modelo…', keys: '␣it', leader: 'it', group: 'modelo template inserir insert cursor obsidian templates', run: ws.templates.beginInsert },
                { id: 'task-promote', title: 'Transformar tarefa em nota', keys: '␣tn', leader: 'tn', group: 'tarefa task nota note promover promote lembrete reminder transformar', run: () => void ws.templates.promoteAtCursor() },
                { id: 'task-toggle', title: 'Marcar / desmarcar tarefa', keys: '␣tt', leader: 'tt', group: 'tarefa task toggle concluir check done', run: () => void ws.templates.toggleAtCursor() },
                { id: 'task-status', title: 'Status da tarefa…', keys: 'gS', group: 'tarefa task status marcação andamento cancelado importante dúvida picker', run: () => void ed.editorRef?.run('ex:taskstatus') },
              ]),
          { id: 'copy-heading-link', title: 'Copiar link para este título', keys: 'Space y h', group: 'link heading section copy wikilink transclusion', run: () => void ed.editorRef?.run('copylink:heading') },
          { id: 'copy-block-link', title: 'Copiar link para este bloco', keys: 'Space y b', group: 'link block id copy wikilink transclusion ^', run: () => void ed.editorRef?.run('copylink:block') },
        ]
      : []),
    { id: 'split', title: ed.splitOn ? 'Hide preview beside source' : 'Show preview beside source', keys: '\\p ⌘⌥P', group: 'editor split side by side render', run: ed.toggleSplit },
    { id: 'vsplit', title: 'Split vertically (:vsplit)', keys: '⌃w v', group: 'pane window side by side', run: () => pn.runWin('vsplit') },
    { id: 'hsplit', title: 'Split horizontally (:split)', keys: '⌃w s', group: 'pane window stacked below', run: () => pn.runWin('split') },
    ...(pn.multi
      ? [
          { id: 'close-pane', title: 'Close pane', keys: '⌃w q', group: 'pane window', run: () => pn.runWin('close') },
          { id: 'only-pane', title: 'Keep only this pane', keys: '⌃w o', group: 'pane window only', run: () => pn.runWin('only') },
          { id: 'zoom-pane', title: pn.zoomed ? 'Unzoom pane (:zoom)' : 'Zoom pane (:zoom)', keys: '⌃w z', group: 'pane window zoom maximize focus tmux', run: () => pn.runWin('zoom') },
          { id: 'equal-panes', title: 'Equalize panes', keys: '⌃w =', group: 'pane window resize', run: () => pn.runWin('equal') },
        ]
      : []),
    { id: 'back', title: 'Previous note', keys: 'H', group: 'history back navigate', run: () => ws.cmd.runAction({ kind: 'historyBack' }) },
    { id: 'forward', title: 'Next note', keys: 'L', group: 'history forward navigate', run: () => ws.cmd.runAction({ kind: 'historyForward' }) },
    { id: 'hover', title: s.hoverPreview ? 'Turn off hover link previews' : 'Turn on hover link previews', keys: 'K', group: 'preview link card', run: () => editorSettings.update({ hoverPreview: !editorSettings.value.hoverPreview }) },
    { id: 'deeplink', title: 'Copy link to this note', group: 'share url deep link lumi open', run: () => ws.copyDeepLink() },
    { id: 'zen', title: zen.on ? 'Sair do modo zen' : 'Modo zen', keys: `${ws.cmd.eff.leader}z :zen`, group: 'zen focus minimal distraction free fullscreen chrome hide bars', run: () => zen.toggle() },
    { id: 'hints', title: 'Hint mode (click by keyboard)', keys: 'F', group: 'navigate vimium labels', run: () => (ws.cmd.hintsOpen = true) },
    { id: 'motion-full', title: 'Movimento: completo', group: 'motion animation full alive', run: () => editorSettings.update({ motion: 'full' }) },
    { id: 'motion-soft', title: 'Movimento: suave', group: 'motion animation soft calm', run: () => editorSettings.update({ motion: 'soft' }) },
    { id: 'motion', title: 'Movimento: reduzido', group: 'motion reduce animation accessibility vestibular', run: () => editorSettings.update({ motion: 'reduced' }) },
    { id: 'refresh', title: 'Refresh notes', keys: 'R', group: 'sync reload', run: () => void notes.refresh() },
    { id: 'next-book', title: 'Next book', keys: ']', group: 'navigate switch', run: () => ws.cycleBook(1) },
    { id: 'prev-book', title: 'Previous book', keys: '[', group: 'navigate switch', run: () => ws.cycleBook(-1) },
    { id: 'manage-books', title: 'Manage books…', group: 'books vault list rename remove', run: () => books.openPicker() },
    { id: 'settings', title: 'Settings', keys: ',', group: 'preferences', run: () => uiState.openSettings('editor') },
    { id: 'vim', title: 'Vim settings & .vimrc', group: 'preferences vimrc keys', run: () => uiState.openSettings('vim') },
    { id: 'appearance', title: 'Theme & appearance', group: 'preferences colour color dark light', run: () => uiState.openSettings('appearance') },
    { id: 'legend', title: s.legend ? 'Hide command legend' : 'Show command legend', group: 'view keys hints', run: () => editorSettings.update({ legend: !editorSettings.value.legend }) },
    { id: 'keys', title: 'Keyboard shortcuts', keys: '?', group: 'help', run: () => (uiState.helpOpen = true) },
    { id: 'book-settings', title: 'Book settings (members, roles)', group: 'vault admin', run: () => (ws.showSettings = true) },
    { id: 'folder-settings', title: 'Pastas e modelos (regras de pasta)', group: 'pastas folders regras rules modelos templates configurações livro', run: () => { ws.settingsTab = 'folders'; ws.showSettings = true; } },
    { id: 'new-book', title: 'New book…', group: 'create vault', run: () => (uiState.createBookOpen = true) },
  ];
}
