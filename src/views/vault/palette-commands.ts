// The command palette's commands for the book shell. Called inside a
// `$derived` (CommandController.paletteCommands), so every state read
// here is tracked and the list follows the workspace.

import { notes } from '../../lib/notes.svelte.ts';
import { adoptHost } from '../../lib/projects2/adopt-host.svelte.ts';
import { books } from '../../lib/books.svelte.ts';
import { uiState } from '../../lib/uistate.svelte.ts';
import { editorSettings } from '../../lib/editor-settings.svelte.ts';
import { structuredFocus } from '../../lib/structured-mode.svelte.ts';
import { zen } from '../../lib/zen.svelte.ts';
import { READING_LEADER, readingEnabled } from '../../lib/reading/entry.svelte.ts';
import type { PaletteCommand } from '../../lib/palette.ts';
import { convCommand, propsCommand } from '../../lib/conv-event.ts';
import { settingsPaletteCommands } from '../../lib/settings/palette-hook.svelte.ts';
import t from '../../lib/i18n/catalog/palette.ts';
import tn from '../../lib/i18n/catalog/nav.ts';
import { fmt } from '../../lib/i18n/core.svelte.ts';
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
  const name = last.kind === 'canvas' ? t.kind.canvas : t.kind.board;
  return [
    { id: 'structuredRead', title: fmt(t.cmd.structuredRead, { name }), keys: 'Esc', group: 'mode view read only canvas board kanban', run: () => structuredFocus.last?.set('read') },
    { id: 'structuredEdit', title: fmt(t.cmd.structuredEdit, { name }), keys: 'e', group: 'mode edit canvas board kanban', run: () => structuredFocus.last?.set('edit') },
    ...(last.kind === 'canvas'
      ? [
          { id: 'canvasZoomIn', title: t.cmd.canvasZoomIn, keys: '+ zi ⌘+', group: 'canvas zoom in bigger magnify', run: () => canvasKey('+') },
          { id: 'canvasZoomOut', title: t.cmd.canvasZoomOut, keys: '_ zo ⌘-', group: 'canvas zoom out smaller', run: () => canvasKey('_') },
          { id: 'canvasFit', title: t.cmd.canvasFit, keys: '0 zf', group: 'canvas zoom fit all overview', run: () => canvasKey('0') },
        ]
      : []),
    ...(last.source ? [{ id: 'structuredSource', title: fmt(t.cmd.structuredSource, { name }), group: 'mode source json markdown raw canvas board kanban', run: () => structuredFocus.last?.source?.() }] : []),
  ];
}

function adoptNote(ws: Workspace, mode: 'adopt' | 'release'): void {
  const n = notes.selected;
  if (n) adoptHost.open({ vaultID: n.vault_id, notePath: n.path, noteID: n.id, mode });
  else ws.flash(t.cmd.issueAdopt, 'warn');
}

export function paletteCommands(ws: Workspace): PaletteCommand[] {
  const ex = ws.explorer;
  const pn = ws.panes;
  const ed = ws.edit;
  const s = editorSettings.value;
  return [
    ...structuredCommands(),
    { id: 'explorer', title: t.cmd.explorer, keys: '-', group: 'files browse yazi floating overlay open navigate', run: () => ex.open() },
    { id: 'books', title: t.cmd.books, keys: 'gb', group: 'livros trocar de livro navigate books switch vault accounts contas', run: ex.openBooks },
    { id: 'root', title: t.cmd.root, keys: 'gh', group: 'navigate home files', run: () => ex.open({ root: true }) },
    { id: 'filter', title: t.cmd.filter, keys: '- /', group: 'search files explorer', run: () => ex.open({ initial: 'filter' }) },
    // SPEC-CORES-TIPOS §7.5: `folder.style` on the selected or current folder.
    { id: 'folder.style', title: t.cmd.folderStyle, keys: '- s', group: 'pasta folder estilo style cor color ícone icon tom tone', run: () => ex.open({ initial: 'folderStyle' }) },
    { id: 'new', title: t.cmd.new, keys: 'a ␣nn', leader: 'nn', group: 'create file nova nota', run: ex.beginCreate },
    { id: 'new-canvas', title: t.cmd.newCanvas, keys: 'a name.canvas ␣nc', leader: 'nc', group: 'create canvas json novo', run: ex.beginCreateCanvas },
    // SPEC-LEITURA §6: `Space v r`, `:ler` (behind appearance.reading.enabled)
    ...(readingEnabled() && ws.pane === 'note'
      ? [{ id: 'read', title: t.cmd.read, keys: '␣vr :ler', leader: READING_LEADER, group: 'ler leitura reading focus foco ritmo paced pacer rsvp ppm', run: () => ws.cmd.startReading() }]
      : []),
    // The quiet note (SPEC-KEYMAP §4.12): the conversation sheet of the note on screen.
    ...(ws.pane === 'note'
      ? [
          { id: 'comment.sheet.toggle', title: t.cmd.conversations, keys: '␣vc C', leader: 'vc', group: 'conversas comentários comments conversations discussão thread', run: () => void convCommand({ toggle: true }) },
          { id: 'issue.props.toggle', title: t.cmd.properties, keys: '␣vp', leader: 'vp', group: 'propriedades properties frontmatter metadados metadata campos fields', run: () => void propsCommand() },
        ]
      : []),
    { id: 'new-board', title: t.cmd.newBoard, keys: '␣nk', leader: 'nk', group: 'create new board kanban obsidian lanes cards novo', run: ex.beginCreateBoard },
    { id: 'home', title: t.cmd.home, keys: '␣gh :inicio', leader: 'gh', group: 'inicio início home começo hoje recentes livros books start', run: () => books.openHome() },
    // Calendar / agenda redesign (2026-12-03): app views in the active
    // pane (:v… = beside it, in a split).
    { id: 'agenda', title: t.cmd.agenda, keys: '␣da :agenda', leader: 'da', group: 'datas dates agenda tarefas prazos due vencendo atrasadas hoje semana', run: () => ws.openApp('agenda') },
    { id: 'agenda-split', title: t.cmd.agendaSplit, keys: ':vagenda', group: 'datas dates agenda split dividir lado', run: () => ws.openApp('agenda', { split: true }) },
    { id: 'calendar', title: t.cmd.calendar, keys: '␣dc :calendario', leader: 'dc', group: 'datas dates calendar calendário mês semana dia month week day', run: () => ws.openApp('calendar') },
    { id: 'calendar-split', title: t.cmd.calendarSplit, keys: ':vcalendario', group: 'datas dates calendar calendário split dividir lado', run: () => ws.openApp('calendar', { split: true }) },
    { id: 'today', title: t.cmd.today, keys: '␣dh ␣nd :hoje', leader: 'dh', group: 'daily diário nota do dia today hoje journal', run: () => void ws.openToday() },
    { id: 'calendar-settings', title: t.cmd.calendarSettings, group: 'calendário calendar ics webcal assinar subscribe daily diário fuso timezone modelo template', run: () => { ws.settingsTab = 'calendar'; ws.showSettings = true; } },
    { id: 'task-statuses-settings', title: t.cmd.taskStatusesSettings, group: 'tarefas tasks status marcações checkbox [ ] [x] [/] [-] [!] [?] importante cancelado andamento', run: () => { ws.settingsTab = 'tasks'; ws.showSettings = true; } },
    { id: 'new-daily', title: t.cmd.newDaily, keys: '␣nd', leader: 'nd', group: 'daily diário nota do dia today hoje create', run: () => void ws.openToday() },
    // SPEC-PROJECTS v2: Space P … opens the project NOTE at a tab in the
    // active pane; Space P o … opens it beside (a split).
    { id: 'project-home', title: t.cmd.projectHome, keys: '␣Pp :projeto', leader: 'Pp', group: 'projeto project scrum sprint marcos milestones épicos epics issues gerenciar', run: () => void ws.openProject('home') },
    { id: 'project-home-split', title: t.cmd.projectHomeSplit, keys: '␣Pop', leader: 'Pop', group: 'projeto project scrum sprint marcos milestones épicos epics issues gerenciar split lado', run: () => void ws.openProject('home', { split: true }) },
    { id: 'project-backlog', title: t.cmd.projectBacklog, keys: '␣Pb :backlog', leader: 'Pb', group: 'projeto backlog scrum cartões cards', run: () => void ws.openProject('backlog') },
    { id: 'project-backlog-split', title: t.cmd.projectBacklogSplit, keys: '␣Pob', leader: 'Pob', group: 'projeto backlog scrum cartões cards split lado', run: () => void ws.openProject('backlog', { split: true }) },
    { id: 'project-sprint', title: t.cmd.projectSprint, keys: '␣Ps :sprint', leader: 'Ps', group: 'projeto sprint atual burndown capacidade fechar scrum', run: () => void ws.openProject('sprint') },
    { id: 'project-sprint-split', title: t.cmd.projectSprintSplit, keys: '␣Pos', leader: 'Pos', group: 'projeto sprint atual burndown capacidade fechar scrum split lado', run: () => void ws.openProject('sprint', { split: true }) },
    { id: 'project-roadmap', title: t.cmd.projectRoadmap, keys: '␣Pr :roadmap', leader: 'Pr', group: 'projeto roadmap linha do tempo timeline marcos épicos gantt', run: () => void ws.openProject('roadmap') },
    { id: 'project-roadmap-split', title: t.cmd.projectRoadmapSplit, keys: '␣Por', leader: 'Por', group: 'projeto roadmap linha do tempo timeline marcos épicos gantt split lado', run: () => void ws.openProject('roadmap', { split: true }) },
    { id: 'project-issues', title: t.cmd.projectIssues, keys: '␣Pi :issues', leader: 'Pi', group: 'projeto issues tabela table tarefas filtro agrupar', run: () => void ws.openProject('issues') },
    { id: 'project-issues-split', title: t.cmd.projectIssuesSplit, keys: '␣Poi', leader: 'Poi', group: 'projeto issues tabela table tarefas filtro agrupar split lado', run: () => void ws.openProject('issues', { split: true }) },
    { id: 'project-reports', title: t.cmd.projectReports, keys: '␣Pg :relatorios', leader: 'Pg', group: 'projeto relatórios reports velocidade velocity burndown burnup gráficos charts', run: () => void ws.openProject('reports') },
    { id: 'project-reports-split', title: t.cmd.projectReportsSplit, keys: '␣Pog', leader: 'Pog', group: 'projeto relatórios reports velocidade velocity burndown burnup gráficos charts split lado', run: () => void ws.openProject('reports', { split: true }) },
    { id: 'project-board', title: t.cmd.projectBoard, keys: '␣Pk', leader: 'Pk', group: 'quadro board kanban', run: () => void ws.openProject('board') },
    { id: 'project-tree', title: t.cmd.projectTree, keys: '␣Pt', leader: 'Pt', group: 'árvore tree', run: () => void ws.openProject('tree') },
    { id: 'project-overview', title: t.cmd.projectOverview, keys: '␣Pv', leader: 'Pv', group: 'overview todos', run: () => void ws.openProject('list', { scope: 'all' }) },
    { id: 'project-plan', title: t.cmd.projectPlan, keys: '␣Pl :plan', leader: 'Pl', group: 'projeto planejar planejamento sprint planning capacidade backlog scrum', run: () => void ws.openProject('backlog', { plan: true }) },
    // SPEC-PROJECTS-V2 §7.1: the open note becomes an issue (and back).
    ...(ws.readOnlyBook || ws.pane !== 'note' || !notes.selected || notes.selected.kind === 'canvas'
      ? []
      : [
          { id: 'issue-adopt', title: t.cmd.issueAdopt, keys: '␣Pa :issue adopt', leader: 'Pa', group: 'issue adotar adopt nota note transformar converter projeto', run: () => adoptNote(ws, 'adopt') },
          { id: 'issue-release', title: t.cmd.issueRelease, keys: ':issue release', group: 'issue release voltar nota note transformar converter soltar', run: () => adoptNote(ws, 'release') },
        ]),
    ...(ws.readOnlyBook
      ? []
      : [
          { id: 'new-project', title: t.cmd.newProject, keys: '␣np', leader: 'np', group: 'projeto project criar create scrum novo', run: () => void ws.createInProject('project') },
          { id: 'new-sprint', title: t.cmd.newSprint, keys: '␣ns', leader: 'ns', group: 'projeto sprint criar create novo scrum', run: () => void ws.createInProject('sprint') },
          { id: 'new-milestone', title: t.cmd.newMilestone, keys: '␣nm', leader: 'nm', group: 'projeto marco milestone criar create novo', run: () => void ws.createInProject('milestone') },
          { id: 'new-epic', title: t.cmd.newEpic, keys: '␣ne', leader: 'ne', group: 'projeto épico epic criar create novo', run: () => void ws.createInProject('epic') },
          { id: 'new-issue', title: t.cmd.newIssue, keys: '␣ni', leader: 'ni', group: 'projeto issue tarefa criar create nova', run: () => void ws.createInProject('issue') },
        ]),
    ...(ws.readOnlyBook
      ? []
      : [{ id: 'new-from-template', title: t.cmd.newFromTemplate, keys: '␣nt', leader: 'nt', group: 'modelo template criar create nova nota new obsidian templates', run: () => ws.templates.beginNew() }]),
    { id: 'new-folder', title: t.cmd.newFolder, keys: 'a dir/', group: 'create directory', run: ex.beginNewFolder },
    ...(ws.pane === 'note'
      ? [
          { id: 'rename', title: t.cmd.rename, keys: 'r', group: 'file', run: ex.beginRename },
          { id: 'delete', title: t.cmd.delete, keys: '- d', group: 'file remove', run: ex.beginDelete },
          { id: 'close-note', title: t.cmd.closeNote, keys: 'q', group: 'home book', run: () => ws.closeNote() },
          ...(ws.readOnlyBook ? [] : [{ id: 'links-convert-note', title: t.cmd.linksConvertNote, keys: ':links convert', group: 'links wikilink markdown converter explicit caminho obsidian', run: () => void ws.links.convert('note') }]),
        ]
      : []),
    ...(ws.readOnlyBook ? [] : [{ id: 'links-convert-book', title: t.cmd.linksConvertBook, keys: ':links convert book', group: 'links wikilink markdown converter explicit caminho obsidian livro book all', run: () => void ws.links.convert('book') }]),
    { id: 'edit', title: ed.mode ? t.cmd.readingView : t.cmd.editNote, keys: '⌘E', group: 'editor', run: () => { if (ed.mode) ed.exit(); else { const t = ws.noteUnderFocus(); if (t) void ed.editNote(t); } } },
    { id: 'live', title: s.editMode === 'live' ? t.cmd.toSource : t.cmd.toLive, keys: '⌘⇧E', group: 'editor', run: () => editorSettings.toggleEditMode() },
    ...(ed.mode
      ? [
          ...(ws.readOnlyBook
            ? []
            : [
                { id: 'insert-template', title: t.cmd.insertTemplate, keys: '␣it', leader: 'it', group: 'modelo template inserir insert cursor obsidian templates', run: ws.templates.beginInsert },
                { id: 'task-promote', title: t.cmd.taskPromote, keys: '␣tn', leader: 'tn', group: 'tarefa task nota note promover promote lembrete reminder transformar', run: () => void ws.templates.promoteAtCursor() },
                { id: 'task-cancel', title: t.cmd.taskCancel, keys: '␣tc', leader: 'tc', group: 'tarefa task cancelar cancel reabrir reopen', run: () => void ws.templates.cancelAtCursor() },
                { id: 'task-recurrence', title: t.cmd.taskRecurrence, keys: '␣tr', leader: 'tr', group: 'tarefa task repetir repeat recorrência recurrence every todo dia', run: () => void ws.templates.recurrenceAtCursor() },
                { id: 'task-toggle', title: t.cmd.taskToggle, keys: '␣tt', leader: 'tt', group: 'tarefa task toggle concluir check done', run: () => void ws.templates.toggleAtCursor() },
                { id: 'task-status', title: t.cmd.taskStatus, keys: 'gS', group: 'tarefa task status marcação andamento cancelado importante dúvida picker', run: () => void ed.editorRef?.run('ex:taskstatus') },
              ]),
          { id: 'copy-heading-link', title: t.cmd.copyHeadingLink, keys: 'Space y h', group: 'link heading section copy wikilink transclusion', run: () => void ed.editorRef?.run('copylink:heading') },
          { id: 'copy-block-link', title: t.cmd.copyBlockLink, keys: 'Space y b', group: 'link block id copy wikilink transclusion ^', run: () => void ed.editorRef?.run('copylink:block') },
        ]
      : []),
    // Reading: `Space t r` on the focused task marker (SPEC-QUADRO-VIVO §9.3).
    ...(!ed.mode && ws.pane === 'note' && !ws.readOnlyBook
      ? [{ id: 'task-recurrence', title: t.cmd.taskRecurrence, keys: '␣tr', leader: 'tr', group: 'tarefa task repetir repeat recorrência recurrence every', run: () => void ws.templates.recurrenceAtCursor() }]
      : []),
    { id: 'split', title: ed.splitOn ? t.cmd.hidePreview : t.cmd.showPreview, keys: '\\p ⌘⌥P', group: 'editor split side by side render', run: ed.toggleSplit },
    { id: 'vsplit', title: t.cmd.vsplit, keys: '⌃w v', group: 'pane window side by side', run: () => pn.runWin('vsplit') },
    { id: 'hsplit', title: t.cmd.hsplit, keys: '⌃w s', group: 'pane window stacked below', run: () => pn.runWin('split') },
    ...(pn.multi
      ? [
          { id: 'close-pane', title: t.cmd.closePane, keys: '⌃w q', group: 'pane window', run: () => pn.runWin('close') },
          { id: 'only-pane', title: t.cmd.onlyPane, keys: '⌃w o', group: 'pane window only', run: () => pn.runWin('only') },
          { id: 'zoom-pane', title: pn.zoomed ? t.cmd.unzoomPane : t.cmd.zoomPane, keys: '⌃w z', group: 'pane window zoom maximize focus tmux', run: () => pn.runWin('zoom') },
          { id: 'equal-panes', title: t.cmd.equalPanes, keys: '⌃w =', group: 'pane window resize', run: () => pn.runWin('equal') },
        ]
      : []),
    { id: 'nav-back', title: tn.cmd.back, keys: '⌃o ␣[ ⌥←', leader: '[', group: 'history back navigate voltar histórico anterior', run: () => ws.nav?.move(-1) },
    { id: 'nav-forward', title: tn.cmd.forward, keys: '⌃i ␣] ⌥→', leader: ']', group: 'history forward navigate avançar histórico próximo', run: () => ws.nav?.move(1) },
    { id: 'window-new', title: tn.window.new, keys: '⌃w N ␣wN', leader: 'wN', group: 'window nova janela aba tab new browser', run: () => ws.newWindow() },
    ...(ws.pane === 'note' ? [{ id: 'window-open-note', title: tn.window.openNote, keys: '⌃w T ␣wT', leader: 'wT', group: 'window nova janela aba tab note nota open abrir', run: () => ws.openNoteWindow() }] : []),
    { id: 'hints-split', title: tn.cmd.hintsSplit, keys: '␣H', leader: undefined, group: 'navigate vimium labels dicas split ao lado', run: () => ws.cmd.openHints(null, true) },
    { id: 'back', title: t.cmd.back, keys: 'H', group: 'history back navigate', run: () => ws.cmd.runAction({ kind: 'historyBack' }) },
    { id: 'forward', title: t.cmd.forward, keys: 'L', group: 'history forward navigate', run: () => ws.cmd.runAction({ kind: 'historyForward' }) },
    { id: 'hover', title: s.hoverPreview ? t.cmd.hoverOff : t.cmd.hoverOn, keys: 'K', group: 'preview link card', run: () => editorSettings.update({ hoverPreview: !editorSettings.value.hoverPreview }) },
    { id: 'deeplink', title: t.cmd.deeplink, group: 'share url deep link lumi open', run: () => ws.copyDeepLink() },
    { id: 'zen', title: zen.on ? t.cmd.zenOff : t.cmd.zenOn, keys: `${ws.cmd.eff.leader}z :zen`, group: 'zen focus minimal distraction free fullscreen chrome hide bars', run: () => zen.toggle() },
    { id: 'hints', title: t.cmd.hints, keys: 'f ␣h ⌃⇧H', group: 'navigate vimium labels dicas', run: () => ws.cmd.openHints() },
    { id: 'motion-full', title: t.cmd.motionFull, group: 'motion animation full alive', run: () => editorSettings.update({ motion: 'full' }) },
    { id: 'motion-soft', title: t.cmd.motionSoft, group: 'motion animation soft calm', run: () => editorSettings.update({ motion: 'soft' }) },
    { id: 'motion', title: t.cmd.motionReduced, group: 'motion reduce animation accessibility vestibular', run: () => editorSettings.update({ motion: 'reduced' }) },
    { id: 'refresh', title: t.cmd.refresh, keys: 'R', group: 'sync reload', run: () => void notes.refresh() },
    { id: 'next-book', title: t.cmd.nextBook, keys: ']', group: 'navigate switch', run: () => ws.cycleBook(1) },
    { id: 'prev-book', title: t.cmd.prevBook, keys: '[', group: 'navigate switch', run: () => ws.cycleBook(-1) },
    { id: 'manage-books', title: t.cmd.manageBooks, keys: ':livros :books', group: 'books vault list rename remove', run: () => books.openPicker() },
    { id: 'settings', title: t.cmd.settings, keys: ',', group: 'preferences', run: () => uiState.openSettings('editor') },
    { id: 'vim', title: t.cmd.vim, group: 'preferences vimrc keys', run: () => uiState.openSettings('vim') },
    { id: 'appearance', title: t.cmd.appearance, group: 'preferences colour color dark light', run: () => uiState.openSettings('appearance') },
    { id: 'legend', title: s.legend ? t.cmd.hideLegend : t.cmd.showLegend, group: 'view keys hints', run: () => editorSettings.update({ legend: !editorSettings.value.legend }) },
    { id: 'keys', title: t.cmd.keys, keys: '?', group: 'help', run: () => (uiState.helpOpen = true) },
    { id: 'book-settings', title: t.cmd.bookSettings, group: 'vault admin', run: () => (ws.showSettings = true) },
    { id: 'folder-settings', title: t.cmd.folderSettings, group: 'pastas folders regras rules modelos templates configurações livro', run: () => { ws.settingsTab = 'folders'; ws.showSettings = true; } },
    { id: 'new-book', title: t.cmd.newBook, group: 'create vault', run: () => (uiState.createBookOpen = true) },
    ...settingsPaletteCommands(),
  ];
}
