// The full keymap, for the `?` overlay and Settings → Keys. Mirrors the
// Apple client's KeymapHelp sections so both clients document one map.
// Written in macOS glyphs; `keymapFor` renders it per platform.

import { keyLabel, MAC } from './platform.ts';

export interface KeymapSection {
  title: string;
  rows: ReadonlyArray<readonly [keys: string, label: string]>;
}

export const KEYMAP: readonly KeymapSection[] = [
  {
    title: 'Explorer (floating — the only navigation)',
    rows: [
      ['-  ⟨leader⟩e  :explore', 'open at this note'],
      ['Explorer button  space', 'open with the mouse / palette'],
      ['j k  ↓ ↑', 'move'],
      ['h  ←  ⌫', 'up a folder (at the root: Livros)'],
      ['l  →', 'enter a folder / open'],
      ['⏎', 'open in this pane'],
      ['⌃v  ⌃s', 'open in a split right / below'],
      ['gg  G  ⌃d ⌃u  5j', 'jump, page, count'],
      ['H  L', 'folder history'],
      ['~  gh  zh', 'book root'],
      ['/  n N', 'filter, next / prev match'],
      ['e', 'edit the note under the cursor'],
      ['f  ⇧F10', 'hints, context menu'],
      ['Esc  q  click outside', 'close'],
    ],
  },
  {
    title: 'Files (in the explorer)',
    rows: [
      ['a', 'new note (a/b/name, dir/)'],
      ['r', 'rename / move (dir/name)'],
      ['d', 'delete (confirm y)'],
      ['y  p', 'yank / paste copy'],
      ['drag a note → folder', 'move it there'],
      ['.', 'show hidden'],
      ['zp', 'preview column'],
      ['R', 'refresh'],
    ],
  },
  {
    title: 'Livros',
    rows: [
      ['gb  botão do livro', 'Livros: todos os livros, por conta'],
      ['j k  3j  gg G  ⌃d ⌃u', 'mover, contagem, topo / fim, meia página'],
      ['⏎  l', 'abrir o livro sob o cursor'],
      ['/  n N  Esc', 'filtrar livros, próximo / anterior, limpar'],
      ['h', 'Contas e servidores (só com 3+ contas)'],
      ['[  ]', 'livro anterior / próximo'],
      ['g1–9  ⌃⌘1–9', 'livro pelo número'],
    ],
  },
  {
    title: 'Início',
    rows: [
      ['Space g h  :inicio', 'voltar ao Início (Esc num livro sem nota aberta)'],
      ['j k  3j  gg G  ⌃d ⌃u', 'mover, contagem, topo / fim, meia página'],
      ['Tab  ⇧Tab', 'próxima / anterior seção (Hoje, Recentes, Livros, Ações)'],
      ['⏎  l  e', 'abrir (numa ação: executa)'],
      ['o', 'abrir a nota em divisão, ao lado da nota do livro'],
      ['m  ⇧F10', 'menu do item: abrir ao lado, reagendar, status, transformar em nota'],
      ['x', 'concluir o item de Hoje'],
      ['gS', 'status da tarefa de Hoje'],
      ['f  F', 'dicas: tudo o que dá para clicar, por letras'],
      ['/  n N', 'filtrar as quatro seções, próximo / anterior'],
      ['h  Esc', 'limpar o filtro, depois o livro de Recentes; Esc depois volta ao livro aberto'],
      ['b', 'Recentes: todos os livros → um livro → … (num livro: só ele)'],
      ['gb  g1–9', 'seção Livros, abrir o livro n'],
      ['r', 'atualizar'],
    ],
  },
  {
    title: 'Note',
    rows: [
      ['i  e  ⌘E', 'edit (vim)'],
      ['j k  d u  f b', 'scroll'],
      ['gg  G', 'top / bottom'],
      ['-  h', 'explorer at this note'],
      ['a  r', 'new / rename (in the explorer)'],
      ['H  L', 'previous / next note'],
      ['q', 'close (back to the book home)'],
      ['y', 'copy note text'],
    ],
  },
  {
    title: 'Links',
    rows: [
      ['gf  ⏎  click', 'follow in this pane'],
      ['⌃w f  ⌃w ⏎  ⌘-click', 'follow in a split (right)'],
      ['⌃w F  ⇧⌘-click', 'follow in a split (below)'],
      ['K  hover', 'preview card'],
      ['j k  ⏎  Esc', 'card: scroll, open, close'],
    ],
  },
  {
    title: 'Editor',
    rows: [
      ['[[  ](', 'link a note'],
      ['⌘K  :link  ⟨leader⟩l', 'link helper'],
      ['⌘V on selection', 'URL → [text](url)'],
      [':q  :wq  ⌘E', 'leave the editor'],
      ['⌘⇧E  :preview', 'live / source'],
      [':settings', 'settings'],
    ],
  },
  {
    title: 'Canvas & board modes',
    rows: [
      ['(opens in) Reading', 'look and navigate — no text changes'],
      ['e  i  ⌘E  the switch', 'Edit: the interactive canvas / board'],
      ['Esc  q  ⌘E', 'back to Reading (nothing selected)'],
      ['Source', 'the raw JSON / markdown in the editor'],
      ['-', 'the explorer — in every mode, canvas and board too'],
      ['h j k l  Tab', 'canvas: pan, next node'],
      ['+ =  zi  ⌘+   /   _  zo  ⌘-', 'canvas: zoom in / out'],
      ['0  zf', 'canvas: fit'],
      ['⏎  gf  ⌃w f', 'canvas: open the node (here / split)'],
      ['a f  H J K L  d  c1-6  u', 'canvas Edit: add, move, delete, color, undo'],
      ['h l  j k  ⏎  /', 'board: column, card, follow link, filter'],
      ['H L J  ⇧arrows  x gt  drag', 'board Reading too: move a card, done (one undo step each)'],
      ['H L J K  a o A  x  dd', 'board Edit: move, new card/column, done, delete'],
    ],
  },
  {
    title: 'Panes',
    rows: [
      ['⌃h ⌃j ⌃k ⌃l', 'pane left / below / above / right'],
      ['⌃w h j k l', 'same, vim window keys'],
      ['⌃w w  ⌃w p', 'next / previous pane'],
      ['⌃w v  :vsplit [note]', 'split right'],
      ['⌃w s  :split [note]', 'split below'],
      ['⌃w q  :q  :close', 'close pane'],
      ['⌃w o  :only', 'keep only this pane'],
      ['⌃w z  :zoom', 'zoom the pane to fill the note area, and back'],
      ['⌃w =', 'equal sizes'],
      ['⌃w < > + -', 'resize (or drag a divider)'],
      ['click', 'focus a pane (the click still acts)'],
      ['double-click a pane header', 'zoom / unzoom'],
      ['drag a note to a pane edge', 'split there (from the explorer)'],
    ],
  },
  {
    title: 'Split preview',
    rows: [
      ['⌃l  ⌃w l', 'read the preview'],
      ['j k  d u', 'scroll'],
      ['{ }  [[ ]]', 'previous / next heading'],
      ['gg  G', 'top / bottom'],
      ['/  n N', 'find, next / prev'],
      ['f', 'hints: links, tasks, copy'],
      ['⏎', 'open the focused link'],
      ['y', 'copy selection / note'],
      ['q  Esc  ⌃h', 'back to the editor'],
    ],
  },
  {
    title: 'App',
    rows: [
      ['space  ⌘K', 'command palette'],
      ['space ;', 'command line (: is vim only)'],
      ['space n n  n c  n k', 'new note / canvas / board (kanban)'],
      [',', 'settings'],
      ['?', 'this help'],
      ['Space g h  :inicio', 'Início: hoje, recentes e livros de todas as contas'],
      ['Space d a  :agenda', 'Agenda: atrasadas, hoje, amanhã, próximos 7 dias'],
      ['Space d c  :calendario', 'Calendário: mês / semana, arrastar reagenda'],
      ['Space d h  Space n d  :hoje', 'a nota de hoje (criada pelo modelo do livro)'],
      ['Space n t', 'nova nota a partir de modelo (a regra da pasta nomeia)'],
      ['Space i t', 'inserir modelo no cursor (editor)'],
      ['Space t n  Space t t', 'tarefa do cursor vira nota / marcar tarefa (editor)'],
      ['⟨leader⟩z  :zen', 'Modo zen: no bars; point at the top-left corner to reveal'],
    ],
  },
];

/** Shortcuts that exist on macOS only (⌃⌘1–9: Ctrl+1–9 is the
 *  browser's tab switcher elsewhere). */
const MAC_ONLY = /\s*⌃⌘1–9/;

/** KEYMAP with platform-correct labels (⌘K vs Ctrl+K). */
export function keymapFor(mac: boolean = MAC): KeymapSection[] {
  return KEYMAP.map((sec) => ({
    title: sec.title,
    rows: sec.rows.map(([k, label]) => [keyLabel(mac ? k : k.replace(MAC_ONLY, ''), mac), label] as const),
  }));
}
