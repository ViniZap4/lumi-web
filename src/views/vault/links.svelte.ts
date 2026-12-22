// The links helpers of the book shell (links contract §3–§4): the
// converter (palette, hover card, context menu, `:links convert [book]`)
// and the "Atualizar N links em M notas" step of a rename / move. Only
// the dialog state lives here; the actions and the planners load lazily
// (links-ui.ts, lib/links-convert.ts).

import type { NoteSummary } from '../../lib/types.ts';
import type { Workspace } from './workspace.svelte.ts';
import tl from '../../lib/i18n/catalog/linksShell.ts';

type UI = typeof import('./links-ui.ts');
let ui: Promise<UI> | null = null;
const loadUI = (): Promise<UI> => (ui ??= import('./links-ui.ts'));

export interface SkippedRow {
  note: string;
  line: number;
  text: string;
  reason: 'missing' | 'ambiguous' | 'unsupported';
}

export type LinksDialog =
  | {
      kind: 'convert';
      scope: 'note' | 'book';
      /** The note's title (note scope). */
      title: string;
      converted: number;
      notesChanged: number;
      skipped: SkippedRow[];
      busy: boolean;
      error: string | null;
      run: () => Promise<void>;
    }
  | {
      kind: 'move';
      /** "Texto.md → Formatação/Texto.md" */
      label: string;
      links: number;
      notes: number;
      rewrite: boolean;
      busy: boolean;
      error: string | null;
      resolve: (choice: 'rewrite' | 'skip' | null) => void;
    }
  | {
      /** "Só mover" cannot keep the notes' own images and links here. */
      kind: 'moveAll';
      label: string;
      links: number;
      notes: number;
      /** Too many notes for one request; else the server is older. */
      tooMany: boolean;
      busy: boolean;
      error: string | null;
      resolve: (choice: 'rewrite' | null) => void;
    };

export class LinksController {
  dialog = $state<LinksDialog | null>(null);

  constructor(private readonly ws: Workspace) {}

  close = (): void => {
    const d = this.dialog;
    if (d && d.kind !== 'convert') d.resolve(null);
    this.dialog = null;
  };

  /** Convert wikilinks to markdown links: the note under focus (or
   *  `noteID`) or the whole book; with `targets`, at once (no dialog). */
  async convert(scope: 'note' | 'book', o: { noteID?: string | null; targets?: Array<{ text?: string; line?: number; col?: number }> } = {}): Promise<void> {
    await (await loadUI()).convert(this.ws, scope, o);
  }

  /** The hover card / menu action on one rendered wikilink. */
  async convertOne(raw: string, fromPath: string): Promise<void> {
    await (await loadUI()).convertOne(this.ws, raw, fromPath);
  }

  /** An ambiguous wikilink: make it explicit for `toPath`. */
  async pickTarget(raw: string, fromPath: string, toPath: string): Promise<void> {
    await (await loadUI()).pickTarget(this.ws, raw, fromPath, toPath);
  }

  /** Rename / move through note.move (see links-ui.ts). */
  async moveWithLinks(moves: Array<{ note: NoteSummary; to: string }>, label: string): Promise<'done' | 'fallback' | 'cancel'> {
    return (await loadUI()).moveWithLinks(this.ws, moves, label);
  }

  /** `:links convert [book]`. */
  runEx = (arg: string): void => {
    const a = arg.trim().split(/\s+/);
    if (a[0] !== 'convert') return void this.ws.flash(tl.usage, 'warn');
    void this.convert(a[1] === 'book' || a[1] === 'livro' ? 'book' : 'note');
  };

  /**
   * Before a rename / move: ask whether to update the links that point at
   * the moved notes. Resolves `rewrite`, `skip` or null (cancelled).
   * Nothing to update → `rewrite` at once (the move still goes through
   * note.move so it lands in one changeset with "Desfazer").
   */
  confirmMove(label: string, counts: { links: number; notes: number }): Promise<'rewrite' | 'skip' | null> {
    if (counts.links === 0) return Promise.resolve('rewrite');
    return new Promise((resolve) => {
      this.dialog = {
        kind: 'move',
        label,
        links: counts.links,
        notes: counts.notes,
        rewrite: true,
        busy: false,
        error: null,
        resolve: (c) => {
          this.dialog = null;
          resolve(c);
        },
      };
    });
  }

  /** "Só mover" is not possible here: every link, or nothing. */
  confirmMoveAll(label: string, counts: { links: number; notes: number }, tooMany: boolean): Promise<boolean> {
    return new Promise((resolve) => {
      this.dialog = {
        kind: 'moveAll', label, links: counts.links, notes: counts.notes, tooMany, busy: false, error: null,
        resolve: (c) => {
          this.dialog = null;
          resolve(c === 'rewrite');
        },
      };
    });
  }
}
