// Vim ex commands of the note editor (`:q`, `:settings`, `:vsplit`…),
// registered once on the global Vim singleton and routed per editor.

import { Vim } from '@replit/codemirror-vim';
import { installYankFlash } from './yank-flash.ts';
import { installVimUndo } from './editor-undo.ts';
import { motionAllowed } from './motion.ts';
import { zen } from './zen.svelte.ts';
import { openCmdline, runShellCommand } from './cmdline.ts';
import { runTableCommandLazy } from './table-keys.ts';
import { parseTableEx } from './table-commands.ts';
import type { EditorView } from '@codemirror/view';
import { alignArg, embedAt, planParamChange, sizeArg, type ParamPatch } from './embed-edit.ts';

/** Per-editor ex handlers. Vim ex commands are registered once on
 *  the global Vim singleton; each dispatches to the editor it ran in
 *  (the engine passes that editor's adapter, `cm.cm6` is its view),
 *  so with several panes `:q` closes the right one. */
export interface ExHandlers {
  exit(): void;
  /** `:q` — the view decides: close the pane, or leave the editor. */
  quit(): void;
  settings(): void;
  toggleMode(): void;
  link(): void;
  split(): void;
  explore(): void;
  follow(): void;
  hover(): void;
  /** `:vsplit [note]` / `:split [note]` / `:only` / `:close`. */
  win(cmd: 'vsplit' | 'split' | 'only' | 'close' | 'zoom', arg: string): void;
  /** `:copylink heading|block` (`Space y h` / `Space y b`, SPEC-PARTE2 §14). */
  copyLink?(kind: 'heading' | 'block'): void;
  /** `:links convert [book]` (links contract §3). */
  links?(arg: string): void;
  /** `gS` / `:taskstatus`: the status picker on a task line
   *  (SPEC-PROJECTS §2.3); false when the caret is not on one. */
  taskStatus?(): boolean;
}
const handlers = new WeakMap<object, ExHandlers>();
let lastFocused: ExHandlers | null = null;
function target(cm: unknown): ExHandlers | null {
  const v = (cm as { cm6?: object } | null)?.cm6;
  return (v && handlers.get(v)) || lastFocused;
}
type ExParams = { args?: string[]; argString?: string };
const argOf = (p: ExParams | undefined) => (p?.argString ?? p?.args?.join(' ') ?? '').trim();

let vimExRegistered = false;
export function registerVimEx(): void {
  if (vimExRegistered) return;
  vimExRegistered = true;
  // Edits are already persisted live; :w / :wq / :x just exit or no-op.
  Vim.defineEx('quit', 'q', (cm: unknown) => target(cm)?.quit());
  Vim.defineEx('wq', 'wq', (cm: unknown) => target(cm)?.exit());
  Vim.defineEx('xit', 'x', (cm: unknown) => target(cm)?.exit());
  Vim.defineEx('write', 'w', () => {});
  // :settings opens the editor settings; :preview flips live/source.
  Vim.defineEx('settings', 'settings', (cm: unknown) => target(cm)?.settings());
  // `:preview split` toggles the side-by-side preview (Source mode).
  Vim.defineEx('preview', 'preview', (cm: unknown, params: ExParams) => {
    if (params?.args?.[0] === 'split') target(cm)?.split();
    else target(cm)?.toggleMode();
  });
  // :link (and the default <leader>l) opens the markdown link helper.
  Vim.defineEx('link', 'link', (cm: unknown) => target(cm)?.link());
  // Panes (SPEC-PARTE2 §2–4): :explore (- and <leader>e), :follow (gf),
  // :hover (K), :vsplit / :split [note], :only, :close.
  Vim.defineEx('explore', 'exp', (cm: unknown) => target(cm)?.explore());
  Vim.defineEx('follow', 'fol', (cm: unknown) => target(cm)?.follow());
  Vim.defineEx('hover', 'hov', (cm: unknown) => target(cm)?.hover());
  Vim.defineEx('vsplit', 'vs', (cm: unknown, p: ExParams) => target(cm)?.win('vsplit', argOf(p)));
  Vim.defineEx('split', 'sp', (cm: unknown, p: ExParams) => target(cm)?.win('split', argOf(p)));
  Vim.defineEx('only', 'on', (cm: unknown) => target(cm)?.win('only', ''));
  Vim.defineEx('close', 'clo', (cm: unknown) => target(cm)?.win('close', ''));
  Vim.defineEx('zoom', 'zo', (cm: unknown) => target(cm)?.win('zoom', ''));
  // :copylink heading|block (`<leader>yh` / `<leader>yb`): copy
  // [[nota#Título]] / [[nota#^id]] for the caret (SPEC-PARTE2 §14).
  Vim.defineEx('copylink', 'copyl', (cm: unknown, p: ExParams) => target(cm)?.copyLink?.(argOf(p) === 'block' ? 'block' : 'heading'));
  // :links convert [book]: wikilinks → explicit markdown links.
  Vim.defineEx('links', 'links', (cm: unknown, p: ExParams) => target(cm)?.links?.(argOf(p)));
  // Modo zen (<leader>z): a per-device shell state, not per editor.
  Vim.defineEx('zen', 'zen', () => zen.toggle());
  // Task status picker (`gS` on a task line, SPEC-PROJECTS §2.3).
  Vim.defineEx('taskstatus', 'tasks', (cm: unknown) => { target(cm)?.taskStatus?.(); });
  // :lumi (and `<leader>;`, `Space ;`) opens lumi's own command line.
  Vim.defineEx('lumi', 'lumi', () => { openCmdline(); });
  // :lumirun <palette id> (the `<leader>nt` / `it` / `tn` / `tt` maps).
  Vim.defineEx('lumirun', 'lumirun', (cm: unknown, p: ExParams) => {
    if (!runShellCommand(argOf(p))) notify(cm, 'comando indisponível aqui');
  });
  // :table <command> [arg] (and the `<leader>|…` maps, SPEC-KEYMAP
  // §4.2): rows, columns, alignment, sort and format of the table under
  // the cursor; nothing outside a table.
  Vim.defineEx('table', 'table', (cm: unknown, p: ExParams) => {
    const v = (cm as { cm6?: EditorView } | null)?.cm6;
    if (v) runTableCommandLazy(v, parseTableEx(argOf(p)));
  });
  // Embed size / alignment on the cursor's line (LFM 1.1 §3.14):
  // `:imgsize 400|640x360|50%|s|m|l|full|orig`, `:imgalign left|center|right|none`.
  Vim.defineEx('imgsize', 'imgs', (cm: unknown, p: ExParams) => {
    const v = sizeArg(argOf(p));
    if (v === undefined) return notify(cm, 'imgsize: use 400, 640x360, 50%, s, m, l, full ou orig');
    embedEx(cm, { size: v });
  });
  Vim.defineEx('imgalign', 'imga', (cm: unknown, p: ExParams) => {
    const v = alignArg(argOf(p));
    if (v === undefined) return notify(cm, 'imgalign: use left, center, right ou none');
    embedEx(cm, { align: v });
  });
  // u / Ctrl-r / :undo / :redo → the session's Y.UndoManager.
  installVimUndo();
  // Neovim-style yank highlight (purely visual).
  installYankFlash(Vim as never, () => !motionAllowed());
}

/** `view`'s ex commands dispatch to `h`; it is also the fallback target. */
export function bindExHandlers(view: object, h: ExHandlers): void {
  handlers.set(view, h);
  lastFocused = h;
}

/** The editor with `h` took focus: ex commands without a view go to it. */
export function focusExHandlers(h: ExHandlers): void {
  lastFocused = h;
}

/** The editor with `h` is going away. */
export function releaseExHandlers(h: ExHandlers): void {
  if (lastFocused === h) lastFocused = null;
}

interface ExView {
  state: { readOnly: boolean; doc: { toString(): string }; selection: { main: { head: number } } };
  dispatch(tr: { changes: { from: number; to: number; insert: string }; userEvent: string }): void;
}

function notify(cm: unknown, msg: string): void {
  (cm as { openNotification?: (m: string, o?: object) => void } | null)?.openNotification?.(msg, { bottom: true, duration: 3000 });
}

/** One ranged change of the parameter run of the embed under the
 *  cursor (or the first on its line), in one transaction. */
function embedEx(cm: unknown, patch: ParamPatch): void {
  const view = (cm as { cm6?: ExView } | null)?.cm6;
  if (!view || view.state.readOnly) return;
  const doc = view.state.doc.toString();
  const pos = view.state.selection.main.head;
  const site = embedAt(doc, pos);
  if (!site) return notify(cm, 'Nenhuma mídia nesta linha');
  const change = planParamChange(doc, site, patch);
  if (!change) return;
  view.dispatch({ changes: change, userEvent: 'input.embed' });
}
