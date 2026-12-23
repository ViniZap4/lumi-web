// The floating explorer (SPEC-PARTE2 §2) — the only navigation — and
// the file operations it runs (create, rename/move, delete, paste,
// drag a note onto a folder). `gb`, the book chip and `h` at the
// explorer's book root open Início on the open book (LUMI-144: there is
// no book switcher).

import { tick } from 'svelte';
import { vaults } from '../../lib/vaults.svelte.ts';
import { notes } from '../../lib/notes.svelte.ts';
import { books } from '../../lib/books.svelte.ts';
import * as api from '../../lib/api.ts';
import { rememberLastNote } from '../../lib/book-home.ts';
import { rememberCursor } from '../../lib/home/home-cursor.ts';
import { noteViewKind } from '../../lib/note-kind.ts';
import { kanbanFormatOf, type KanbanFormat } from '../../lib/kanban/board-text.ts';
import { dirOf, normalizePath, type Entry } from '../../lib/notetree.ts';
import { movedPath, copyTitle, noteCreateInput, folderStylesTouched, type NewNoteKind } from '../../lib/fileops.ts';
import { kinds } from '../../lib/kind-index.svelte.ts';
import { findLeaf } from '../../lib/pane-tree.ts';
import { freshStructured } from '../../lib/structured-mode.svelte.ts';
import type { MillerNav } from '../../lib/miller.svelte.ts';
import type { ShellAction } from '../../lib/shell-keymap.ts';
import type { OpenWhere } from '../../lib/link-open.ts';
import type { FxOps, FxPrompt, FxPlan, FxInitial } from '../../components/explorer/fx-types.ts';
import type { Workspace } from './workspace.svelte.ts';
import type { Created } from '../../lib/templates/templates.ts';
import { ApiError, type NoteSummary } from '../../lib/types.ts';
import { fmt, plural } from '../../lib/i18n/core.svelte.ts';
import t from '../../lib/i18n/catalog/explorer.ts';
import { codeMessage, errorMessage } from '../../lib/error-message.ts';

/** The structural-offline hint in the active language. */
export function offlineHintText(): string {
  return t.offlineHint;
}

export type FxState = { startNote: string | null; startDir: string; initial: FxInitial; key: number };
export type FxOpen = { initial?: FxInitial; root?: boolean; dir?: string; auto?: boolean; /** Start in this note's folder with its row selected. */ note?: string };

export function errText(e: unknown): string {
  return errorMessage(e);
}

export class ExplorerController {
  fx = $state<FxState | null>(null);
  yanked = $state<Entry | null>(null);
  /** Transient hint for actions that need the network. */
  offlineHint = $state<string | null>(null);
  /** Folder the explorer last showed (it reopens there with no note). */
  private dir = '';
  private key = 0;
  private leaf: string | null = null;
  private hintTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly ws: Workspace) {}

  /** The book changed: forget the overlay and the yank. */
  reset(): void {
    this.fx = null;
    this.dir = '';
    this.yanked = null;
  }

  destroy(): void {
    if (this.hintTimer) clearTimeout(this.hintTimer);
  }

  /** Open the floating explorer: at the open note's folder, the last
   *  folder it showed, or the book root (`root`); running `initial` (a
   *  prompt) once open. */
  open = (o: FxOpen = {}): void => {
    const ws = this.ws;
    if (ws.locked) return ws.focusLocked();
    ws.hover.intent.hide();
    this.leaf = ws.panes.activeLeafId;
    const st = ws.panes.state;
    const l = st ? findLeaf(st.root, ws.panes.activeLeafId) : null;
    const at = o.note ? notes.list.find((n) => n.id === o.note) : null;
    const note = at ? at.id : o.root || o.dir != null || ws.pane !== 'note' ? null : (l?.note ?? notes.selectedID);
    this.fx = { startNote: note, startDir: at ? dirOf(at.path) : o.root ? '' : (o.dir ?? this.dir), initial: o.initial ?? null, key: ++this.key };
  };

  /** `gb`, the book chip, palette "Livros" / "Trocar de livro", `h` at
   *  the explorer's book root: Início with the cursor on the open book's
   *  row and the filter empty (SPEC-PARTE2 §2 "Books", LUMI-144). */
  openBooks = (): void => {
    this.ws.hover.intent.hide();
    if (this.fx) this.close();
    if (books.activeID) rememberCursor({ key: 'b:' + books.activeID, hint: 0, touched: true });
    books.openHome();
  };

  close = (dir?: string): void => {
    if (dir != null) this.dir = dir;
    this.fx = null;
    // Focus returns to the note, or to the home.
    void tick().then(() => {
      const a = document.activeElement;
      if (a && a !== document.body && this.ws.rootEl?.contains(a)) return;
      if (this.ws.locked) return this.ws.focusLocked();
      if (this.ws.pane === 'note') this.ws.panes.focusLeaf(this.ws.panes.activeLeafId);
      else this.ws.homeEl?.focus({ preventScroll: true });
    });
  };

  /** A row was opened (Enter / Ctrl-v / Ctrl-s / click). */
  openNote = (id: string, where: OpenWhere, from?: HTMLElement | null): void => {
    const leaf = this.leaf ?? this.ws.panes.activeLeafId;
    const d = notes.list.find((n) => n.id === id);
    if (d) this.dir = dirOf(d.path);
    this.ws.openIn(id, where, leaf, { from, closeFx: true });
  };

  /** An app key typed inside the overlay (palette, help, …). */
  app = (a: ShellAction): void => {
    this.close();
    this.ws.cmd.runAction(a);
  };

  /** Top-bar crumb `i`: the explorer at that folder. */
  exploreCrumb(i: number): void {
    this.open({ dir: this.ws.noteCrumbs.slice(0, i + 1).join('/') });
  }

  // ---- prompts that need the network ----------------------------------------

  showOfflineHint(): void {
    this.offlineHint = offlineHintText();
    if (this.hintTimer) clearTimeout(this.hintTimer);
    this.hintTimer = setTimeout(() => (this.offlineHint = null), 4000);
  }

  private prompt(initial: FxInitial): void {
    if (this.ws.structuralOffline) return this.showOfflineHint();
    this.open({ initial });
  }

  beginCreate = (): void => this.prompt('create');
  /** `a` prompt prefilled with `.canvas` (POST kind:"canvas"). */
  beginCreateCanvas = (): void => this.prompt('createCanvas');
  /** The `a` prompt in board mode: a Kanban note (palette "Novo quadro", `Space n k`). */
  beginCreateBoard = (): void => this.prompt('createBoard');
  beginRename = (): void => this.prompt('rename');
  beginDelete = (): void => this.prompt('delete');
  beginNewFolder = (): void => this.prompt('newFolder');

  // ---- file operations ------------------------------------------------------

  readonly ops: FxOps = {
    offline: () => this.ws.structuralOffline,
    run: (p, plan, n) => this.runPlan(p, plan, n),
    remove: async (entry) => {
      if (entry.kind !== 'note') return;
      const ws = this.ws;
      const wasOpen = ws.pane === 'note' && notes.selectedID === entry.note.id;
      if (ws.panes.multi && wasOpen) ws.panes.closeLeaf(ws.panes.primaryLeaf);
      const vid = vaults.selectedID;
      if (!vid) return;
      if (notes.selectedID === entry.note.id) await notes.deleteSelected();
      else {
        await api.deleteNote(vid, entry.note.id);
        await notes.refresh();
      }
      if (wasOpen) rememberLastNote(vid, null);
    },
    paste: async (src, n) => {
      if (src.kind !== 'note') return;
      if (this.ws.structuralOffline) throw new Error(offlineHintText());
      const vid = vaults.selectedID;
      if (!vid) return;
      if (src.note.vault_id !== vid) throw new Error(t.flash.pasteOtherBook);
      const c = await api.getNoteContent(vid, src.note.id);
      const taken = new Set(notes.list.map((x) => x.title));
      const view = noteViewKind({ path: src.note.path, kind: src.note.kind ?? c.kind, frontmatter: c.frontmatter });
      // A board's marker lives in the frontmatter: the copy carries it.
      const kind = view === 'markdown' ? undefined : view;
      let body = c.body ?? '';
      let unread = false;
      const from = normalizePath(src.note.path || src.note.id + '.md');
      if (view !== 'canvas' && dirOf(from) !== n.dir && body.includes('](')) ({ body, unread } = await (await import('./relink-copy.ts')).relinkCopy(vid, body, from, n.dir));
      this.stillIn(vid, t.flash.pasteBookChanged);
      await this.createNoteIn(n, vid, copyTitle(src.note.title ?? src.name, taken), n.dir, body, kind, kanbanFormatOf(c.frontmatter) ?? 'board');
      if (unread) this.ws.flash(t.flash.pasteNoFiles, 'warn');
    },
    move: async (key, folder) => {
      const vid = vaults.selectedID;
      const note = notes.list.find((n) => 'n:' + n.id === key);
      if (!note || !vid) return null;
      const file = normalizePath(note.path || note.id + '.md').split('/').pop()!;
      const path = `${folder.path}/${file}`;
      if (normalizePath(note.path) === path) return null;
      const how = await this.moveWithLinks(vid, [{ note, to: path }], `${normalizePath(note.path)} → ${path}`);
      if (how === 'cancel') return null;
      if (how === 'done') return fmt(t.flash.movedFile, { file, folder: folder.path });
      const updated = await this.patchIn(vid, note.id, { path });
      return updated ? fmt(t.flash.movedFile, { file, folder: folder.path }) : null;
    },
    copyLink: (e) => this.ws.copyLinkTo(e, this.ws.pane === 'note' ? (notes.selected?.path ?? '') : ''),
    folderGone: (path) => this.followStyles(path, null),
    refresh: () => void notes.refresh(),
  };

  /** Run a create / rename / move plan against the explorer's state `n`. */
  async runPlan(p: FxPrompt, plan: FxPlan, n: MillerNav): Promise<void> {
    if (plan.kind === 'error') throw new Error(plan.message);
    if (plan.kind === 'none') return;
    const vid = vaults.selectedID;
    if (!vid) return;
    try {
      if (plan.kind === 'folder' && 'path' in plan) {
        n.addFolder(plan.path);
        n.goTo(plan.path);
        this.ws.flash(fmt(t.flash.folderCreated, { path: plan.path }));
      } else if (plan.kind === 'folder') {
        await this.moveFolder(vid, plan.from, plan.to, n);
      } else if (plan.kind === 'note' && 'folder' in plan) {
        await this.createNoteIn(n, vid, plan.title, plan.folder, '', plan.noteKind, undefined, true);
      } else if (plan.kind === 'note' && p.kind === 'rename' && p.entry.kind === 'note') {
        const input: { title?: string; path?: string } = {};
        if (plan.title) input.title = plan.title;
        const note = p.entry.note;
        let moved = false;
        if (plan.path) {
          // note.move: the file moves and every link to it is rewritten in
          // one changeset (links contract §4); "Só mover" / an older
          // server falls back to the plain PATCH.
          const how = await this.moveWithLinks(vid, [{ note, to: plan.path }], `${normalizePath(note.path)} → ${plan.path}`);
          if (how === 'cancel') return;
          if (how === 'done') moved = true;
          else input.path = plan.path;
        }
        const updated = input.title || input.path ? await this.patchIn(vid, note.id, input) : (notes.list.find((x) => x.id === note.id) ?? null);
        if (updated && plan.path) {
          n.reveal(updated.id);
          if (!moved) this.ws.flash(fmt(t.flash.movedTo, { path: updated.path }));
        }
      }
    } catch (e) {
      throw new Error(errText(e));
    }
  }

  /** A create goes to the open book: it must still be `vid`. The explorer
   *  closed with the old one, so a notice says it too. */
  private stillIn(vid: string, text: string): void {
    if (vaults.selectedID === vid) return;
    this.ws.flash(text, 'warn');
    throw new Error(text);
  }

  /** PATCH a note of the book `vid`, open or not by now. */
  private patchIn(vid: string, id: string, input: { title?: string; path?: string }): Promise<NoteSummary | null> {
    return vaults.selectedID === vid ? notes.patch(id, input) : api.updateNote(vid, id, input);
  }

  /** One request, which already names the final path: POST /notes writes at
   *  the book's root, where every member would read a note meant for a
   *  restricted folder. So a failure here never falls back to it. */
  private async createNoteIn(n: MillerNav, vid: string, title: string, folder: string, body = '', kind?: NewNoteKind, format?: KanbanFormat, fresh = false): Promise<void> {
    // A folder with a rule (SPEC-TEMPLATES §3): `note.create` on the
    // executor, which names, fills and shapes the note. Copies (paste)
    // keep their own text: never through a rule.
    if (fresh && (await this.createByRule(n, vid, title, folder, kind))) return;
    this.stillIn(vid, t.flash.newBookChanged);
    const input = noteCreateInput(title, body, kind, format);
    if (folder) {
      const L = await import('../../lib/templates/templates.ts');
      this.stillIn(vid, t.flash.newBookChanged);
      const c = await this.sent(L, L.createInFolder(vid, folder, input, new Set(notes.list.map((x) => x.path))));
      return this.landed(n, vid, folder, c, fresh && kind === 'canvas');
    }
    if (notes.vaultID !== vid) throw new Error(t.flash.createFailed); // the book changed meanwhile
    // A new (empty) canvas opens in Edit: Reading would show nothing to do.
    const created = await notes.create(input, fresh && kind === 'canvas' ? (c, vid) => freshStructured.mark(vid, c.id) : undefined);
    if (created) n.reveal(created.id);
  }

  /** true when `folder` has a rule and note.create made the note. */
  private async createByRule(n: MillerNav, vid: string, title: string, folder: string, kind?: NewNoteKind): Promise<boolean> {
    const L = await import('../../lib/templates/templates.ts');
    const cfg = await L.templateConfig(vid);
    this.stillIn(vid, t.flash.newBookChanged);
    if (!L.folderHasRule(cfg, folder)) return false;
    const path = (folder ? folder + '/' : '') + title + (kind === 'canvas' ? '.canvas' : '');
    const c = await this.sent(L, L.createNote(vid, { path, ...(kind === 'canvas' ? { kind: 'canvas' as const } : kind === 'kanban' ? { kind: 'board' as const } : {}) }));
    await this.landed(n, vid, folder, c, c.kind === 'canvas');
    return true;
  }

  private async sent(L: typeof import('../../lib/templates/templates.ts'), made: Promise<Created>): Promise<Created> {
    try {
      return await made;
    } catch (e) {
      throw new Error((e instanceof ApiError && codeMessage(e)) || L.opMessage(e, t.flash.createFailed));
    }
  }

  /** The executor made the note: show it, unless another book was opened
   *  meanwhile (the note is in its own). */
  private async landed(n: MillerNav, vid: string, folder: string, c: Created, inEdit: boolean): Promise<void> {
    if (vaults.selectedID !== vid) return;
    await notes.refresh();
    if (vaults.selectedID !== vid) return;
    const id = c.id ?? notes.list.find((x) => x.path === c.path)?.id ?? null;
    if (folder) n.removeFolder(folder);
    if (c.rule != null) this.ws.flash(fmt(t.flash.folderRule, { path: c.path, rule: c.rule || t.flash.ruleRoot }));
    if (!id) return;
    if (inEdit) freshStructured.mark(vid, id);
    await notes.select(id);
    n.reveal(id);
  }

  /** Folder styles follow a folder move / delete (SPEC-CORES-TIPOS §7.4).
   *  The chunk loads only when an entry names the folder. */
  private followStyles(from: string, to: string | null, vid = vaults.selectedID): void {
    if (!vid || !folderStylesTouched(kinds.folders(vid), from)) return;
    void import('../../lib/folder-styles.ts').then((m) => m.followFolderMove(vid, from, to));
  }

  private async moveFolder(vid: string, from: string, to: string, ex: MillerNav): Promise<void> {
    if (ex.extraDirs.has(from) && !notes.list.some((n) => movedPath(n.path, from, to))) {
      ex.removeFolder(from);
      ex.addFolder(to);
      ex.goTo(dirOf(to), 'd:' + to);
      this.followStyles(from, to, vid);
      return;
    }
    // A restricted folder on, under or around it (SPEC-ENTERPRISE §8.8): the
    // server moves its notes and rules in one step; an older server (404)
    // keeps the per-note moves below. Lazy chunk.
    const moves = notes.list
      .map((n) => ({ n, path: movedPath(n.path || n.id + '.md', from, to) }))
      .filter((m): m is { n: (typeof notes.list)[number]; path: string } => m.path != null);
    const client = books.clientForVault(vid);
    const r = client && kinds.book(vid).restricted?.length ? await (await import('../../lib/folder-rules.ts')).renameRestricted(client, vid, from, to) : -1;
    if (r >= 0) {
      ex.goTo(dirOf(to), 'd:' + to);
      this.followStyles(from, to, vid);
      this.ws.flash(plural(t.flash.movedNotes, r, { to }));
      return;
    }
    const how = moves.length ? await this.moveWithLinks(vid, moves.map((m) => ({ note: m.n, to: m.path })), `${from}/ → ${to}/`) : 'fallback';
    if (how === 'cancel') return;
    if (how === 'done') {
      ex.goTo(dirOf(to), 'd:' + to);
      this.followStyles(from, to, vid);
      return;
    }
    let done = 0;
    for (const m of moves) {
      this.ws.flash(fmt(t.flash.moving, { done: ++done, total: moves.length }));
      await this.patchIn(vid, m.n.id, { path: m.path });
    }
    ex.goTo(dirOf(to), 'd:' + to);
    this.followStyles(from, to, vid);
    this.ws.flash(plural(t.flash.movedNotes, moves.length, { to }));
  }

  private moveWithLinks(vid: string, moves: Array<{ note: NoteSummary; to: string }>, label: string): Promise<'done' | 'fallback' | 'cancel'> {
    return this.ws.links.moveWithLinks(vid, moves, label);
  }
}
