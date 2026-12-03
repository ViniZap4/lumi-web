// CodeMirror glue for the markdown link helper (lib/links.ts).
//
//   - typing `[[` opens a note picker; picking rewrites `[[query` (and a
//     closing `]]`, if typed) to a link in the "Formato dos links"
//     (link-format.ts: `[Title](<relative/path.md>)` by default)
//   - typing `[label](` opens the same picker for the destination
//   - `insertLink` (⌘/Ctrl-K, vim `:link` / `<leader>l`) starts either
//     flow: with a selection it becomes `[selection](` + picker
//   - pasting a URL over a single-line selection makes `[sel](url)`
//   - the editor suggestions (SPEC-PARTE2 §13: wikilink headings and
//     embeds, tags, callouts, fence languages, frontmatter, `/`
//     snippets, closers, words already used) share the same popup;
//     their providers load lazily from ./suggest/ at the first line
//     that looks like a trigger
//
// Every edit is ONE ranged change over exactly the text being replaced
// (CRDT client protocol: never replace the document), so y-codemirror
// forwards a minimal Y.Text delete+insert.

import { Prec, type Extension } from '@codemirror/state';
import { EditorView, keymap, type KeyBinding } from '@codemirror/view';
import {
  acceptCompletion,
  autocompletion,
  closeCompletion,
  completionKeymap,
  completionStatus,
  moveCompletionSelection,
  selectedCompletion,
  startCompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from '@codemirror/autocomplete';
import type { NoteSummary } from './types.ts';
import { linkCandidates, linkFromPaste, type LinkCandidate } from './links.ts';
import { markdownDestination, markdownNoteLink, noteLink, relativePath, relativizePastedLink, type LinkFormat } from './link-format.ts';
import { parseDeepLink } from './deeplink.ts';
import { NOTE_DRAG_TYPE, dropSide, noteIdOfKey } from './pane-drop.ts';
import type { SuggestDeps } from './suggest/source.ts';
import { suggestHint } from './suggest/hint.ts';
import { softAnchor, suppressField, suppressSoft } from './suggest/suppress.ts';

export interface LinkHelperDeps {
  notes: () => readonly NoteSummary[];
  /** Path of the note being edited (links are relative to it). */
  fromPath: () => string;
  selfID: () => string | null;
  /** Put the editor in a state where typing inserts at `pos` (vim:
   *  leave visual/normal mode). Optional. */
  ensureInsert?: (view: EditorView, pos: number) => void;
  /** Book-wide suggestions (tags, headings, …); absent = links only. */
  suggest?: SuggestDeps;
  /** False while typed keys are not text (vim NORMAL/VISUAL): nothing
   *  opens by itself then. */
  typing?: (view: EditorView) => boolean;
  /** "Formato dos links" (links contract §2; default markdown). */
  linkFormat?: () => LinkFormat;
  /** The open book (a pasted deep link to one of its notes becomes a link). */
  vaultID?: () => string | null;
}

export interface LinkHelperOptions {
  /** Open the popup while typing (the per-mode "Sugestões" setting).
   *  Off: only ⌘K / `:link` / Ctrl-Space open it. Default on. */
  activateOnTyping?: boolean;
}

const SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i;
// `[[target#…` (headings), `[[…|alias` and `![[` (embeds) belong to
// the suggestion providers: they stay wikilinks.
const WIKI_RE = /\[\[[^\]\n#|]{0,120}$/;
const DEST_RE = /\[([^\]\n]{0,200})\]\(([^)\s]{0,200})$/;

function option(c: LinkCandidate, apply: Completion['apply']): Completion {
  return { label: c.title, detail: c.folder ? c.folder + '/' : '/', type: 'note', apply, boost: 0 };
}

/** With an empty query the most recently updated notes come first. */
function candidates(deps: LinkHelperDeps, q: string): LinkCandidate[] {
  const notes = deps.notes();
  const cands = linkCandidates(notes, q, { excludeID: deps.selfID(), limit: q.trim() ? 40 : 100000 });
  if (q.trim()) return cands;
  const at = new Map(notes.map((n) => [n.id, n.updated_at ?? '']));
  return cands.sort((a, b) => (at.get(b.id) ?? '').localeCompare(at.get(a.id) ?? '')).slice(0, 40);
}

/** Change for a `[[query` trigger: replaces `[[query` (+ `]]`). */
export function wikiTriggerChange(
  doc: { sliceString(from: number, to: number): string },
  triggerFrom: number,
  to: number,
  c: Pick<LinkCandidate, 'title' | 'path'>,
  fromPath: string,
  format: LinkFormat = 'markdown',
  notes: readonly { path: string }[] = [],
): { from: number; to: number; insert: string } {
  const end = doc.sliceString(to, to + 2) === ']]' ? to + 2 : to;
  return { from: triggerFrom, to: end, insert: noteLink(format, notes, fromPath, c) };
}

/** Change for a `[label](query` trigger. An empty label takes the
 *  note title; a `)` already after the cursor is reused. */
export function destTriggerChange(
  doc: { sliceString(from: number, to: number): string },
  linkFrom: number,
  label: string,
  queryFrom: number,
  to: number,
  c: Pick<LinkCandidate, 'title' | 'path'>,
  fromPath: string,
): { from: number; to: number; insert: string } {
  const end = doc.sliceString(to, to + 1) === ')' ? to + 1 : to;
  if (!label) return { from: linkFrom, to: end, insert: markdownNoteLink(fromPath, c) };
  return { from: queryFrom, to: end, insert: markdownDestination(relativePath(fromPath, c.path)) + ')' };
}

export function linkCompletionSource(deps: LinkHelperDeps) {
  return (ctx: CompletionContext): CompletionResult | null => {
    if (!ctx.explicit && ctx.view && deps.typing && !deps.typing(ctx.view)) return null;
    const wiki = ctx.matchBefore(WIKI_RE);
    if (wiki && !(wiki.from > 0 && ctx.state.sliceDoc(wiki.from - 1, wiki.from) === '!')) {
      const q = wiki.text.slice(2);
      const cands = candidates(deps, q);
      if (cands.length === 0) return null;
      return {
        from: wiki.from + 2,
        filter: false,
        options: cands.map((c) =>
          option(c, (view, _completion, _from, to) => {
            const ch = wikiTriggerChange(view.state.doc, wiki.from, to, c, deps.fromPath(), deps.linkFormat?.() ?? 'markdown', deps.notes());
            view.dispatch({ changes: ch, selection: { anchor: ch.from + ch.insert.length }, userEvent: 'input.complete' });
          }),
        ),
      };
    }
    const dest = ctx.matchBefore(DEST_RE);
    if (dest) {
      const m = DEST_RE.exec(dest.text)!;
      const label = m[1];
      const q = m[2];
      if (SCHEME_RE.test(q) || q.startsWith('#')) return null; // a URL / anchor
      const linkFrom = dest.from;
      if (linkFrom > 0 && ctx.state.sliceDoc(linkFrom - 1, linkFrom) === '!') return null; // image
      const queryFrom = ctx.pos - q.length;
      const cands = candidates(deps, q.replace(/%20/g, ' '));
      if (cands.length === 0) return null;
      return {
        from: queryFrom,
        filter: false,
        options: cands.map((c) =>
          option(c, (view, _completion, _from, to) => {
            const ch = destTriggerChange(view.state.doc, linkFrom, label, queryFrom, to, c, deps.fromPath());
            view.dispatch({ changes: ch, selection: { anchor: ch.from + ch.insert.length }, userEvent: 'input.complete' });
          }),
        ),
      };
    }
    return null;
  };
}

type SuggestModule = typeof import('./suggest/source.ts');
let suggestMod: Promise<SuggestModule> | null = null;
/** The providers chunk (loaded once, at the first trigger). */
export function loadSuggest(): Promise<SuggestModule> {
  suggestMod ??= import('./suggest/source.ts');
  return suggestMod;
}

/** An editor closed: the book index is dropped unless one reopens. */
export function releaseSuggest(): void {
  void suggestMod?.then((m) => m.scheduleForget());
}

/** Book-wide suggestions: a cheap trigger test, then the lazy chunk. */
export function suggestCompletionSource(deps: LinkHelperDeps) {
  return (ctx: CompletionContext): CompletionResult | null | Promise<CompletionResult | null> => {
    const s = deps.suggest;
    if (!s) return null;
    if (!ctx.explicit && ctx.view && deps.typing && !deps.typing(ctx.view)) return null;
    const line = ctx.state.doc.lineAt(ctx.pos);
    const before = line.text.slice(0, ctx.pos - line.from);
    const fm = line.number > 1 && ctx.state.doc.line(1).text.trimEnd() === '---';
    if (!fm && !suggestHint(before, s.providers?.() ?? { snippets: true, closers: true, words: true })) return null;
    return loadSuggest().then((m) => (ctx.aborted ? null : m.runSuggest(ctx, s)));
  };
}

/** ⌘K / `:link`: start the link flow at the cursor or around the
 *  selection. Returns true (always handled). */
export function insertLink(view: EditorView, deps: Pick<LinkHelperDeps, 'ensureInsert'>): boolean {
  const sel = view.state.selection.main;
  const text = view.state.sliceDoc(sel.from, sel.to);
  let cursor: number;
  if (!sel.empty && !text.includes('\n')) {
    // `[selection](` + picker for the destination.
    view.dispatch({
      changes: [
        { from: sel.from, insert: '[' },
        { from: sel.to, insert: '](' },
      ],
      userEvent: 'input',
    });
    cursor = sel.to + 3;
  } else {
    view.dispatch({ changes: { from: sel.head, insert: '[[' }, userEvent: 'input' });
    cursor = sel.head + 2;
  }
  view.dispatch({ selection: { anchor: cursor } });
  deps.ensureInsert?.(view, cursor);
  view.focus();
  startCompletion(view);
  return true;
}

/** A pasted deep link (`…#/b/<vault>/n/<id>` or `/p/<path>`) to a note
 *  of the open book → a link in the chosen format; else null. */
export function linkFromDeepLink(text: string, deps: Pick<LinkHelperDeps, 'notes' | 'fromPath' | 'linkFormat' | 'vaultID'>): string | null {
  const s = (text ?? '').trim();
  const at = s.indexOf('#/b/');
  if (at < 0 || /\s/.test(s) || !(s.startsWith('#/') || /^(https?|lumi):/i.test(s))) return null;
  const l = parseDeepLink(s.slice(at));
  const vid = deps.vaultID?.();
  if (!l || !vid || l.vault !== vid) return null;
  const notes = deps.notes();
  const n = l.note ? notes.find((x) => x.id === l.note) : l.path ? notes.find((x) => x.path === l.path) : null;
  if (!n) return null;
  return noteLink(deps.linkFormat?.() ?? 'markdown', notes, deps.fromPath(), { path: n.path || n.id + '.md', title: n.title });
}

/** Paste: a URL over a selection → `[selection](url)`; a copied lumi
 *  link (root-anchored, from `Space y h` / `y b`) → relative to this
 *  note; a deep link to a note of this book → a link to it. */
export function pasteLinkHandler(deps?: Pick<LinkHelperDeps, 'notes' | 'fromPath' | 'linkFormat' | 'vaultID'>): Extension {
  return EditorView.domEventHandlers({
    paste(e, view) {
      const sel = view.state.selection.main;
      if (view.state.selection.ranges.length > 1) return false;
      const clip = e.clipboardData?.getData('text/plain') ?? '';
      let link = sel.empty ? null : linkFromPaste(view.state.sliceDoc(sel.from, sel.to), clip);
      if (!link && deps) link = relativizePastedLink(clip, deps.fromPath(), deps.notes()) ?? linkFromDeepLink(clip, deps);
      if (!link) return false;
      e.preventDefault();
      view.dispatch({
        changes: { from: sel.from, to: sel.to, insert: link },
        selection: { anchor: sel.from + link.length },
        userEvent: 'input.paste',
      });
      return true;
    },
  });
}

/** Drop a note from the explorer into the text (not on a pane edge,
 *  which splits) → a link to it at the drop point. */
export function noteDropHandler(deps: Pick<LinkHelperDeps, 'notes' | 'fromPath' | 'linkFormat' | 'selfID'>): Extension {
  const atEdge = (e: DragEvent, view: EditorView): boolean => {
    const host = (view.dom.closest('[data-leaf]') as HTMLElement | null) ?? view.dom;
    const r = host.getBoundingClientRect();
    return !!dropSide(r, e.clientX, e.clientY);
  };
  const isNote = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes(NOTE_DRAG_TYPE);
  return EditorView.domEventHandlers({
    dragover(e, view) {
      if (!isNote(e) || atEdge(e, view)) return false;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'link';
      return true;
    },
    drop(e, view) {
      if (!isNote(e) || atEdge(e, view)) return false;
      const id = noteIdOfKey(e.dataTransfer?.getData(NOTE_DRAG_TYPE) ?? '');
      const notes = deps.notes();
      const n = id ? notes.find((x) => x.id === id) : null;
      if (!n || view.state.readOnly) return false;
      e.preventDefault();
      e.stopPropagation();
      const pos = view.posAtCoords({ x: e.clientX, y: e.clientY }) ?? view.state.selection.main.head;
      const link = noteLink(deps.linkFormat?.() ?? 'markdown', notes, deps.fromPath(), { path: n.path || n.id + '.md', title: n.title });
      view.dispatch({ changes: { from: pos, insert: link }, selection: { anchor: pos + link.length }, userEvent: 'input.drop' });
      view.focus();
      return true;
    },
  });
}

/**
 * Escape closes the picker only when it is SHOWN. While a query is
 * merely pending (every keystroke starts one, ~100 ms) Escape cancels
 * it and still reaches vim: with the stock binding a quick `abc<Esc>u`
 * stayed in INSERT and typed the `u` instead of undoing.
 */
export const completionEscape: KeyBinding = {
  key: 'Escape',
  run: (view) => {
    const status = completionStatus(view.state);
    if (status === 'active') {
      const sel = selectedCompletion(view.state);
      const soft = sel ? softAnchor.get(sel) : undefined;
      if (soft) {
        // A dismissed word / closer stays closed until the caret leaves
        // it, and Esc still reaches vim: a passive popup must not cost
        // a second Esc to leave INSERT.
        view.dispatch({ effects: suppressSoft.of(soft) });
        closeCompletion(view);
        return false;
      }
      return closeCompletion(view);
    }
    if (status === 'pending') closeCompletion(view);
    return false;
  },
};

/** Words and closers are soft (SPEC-PARTE2 §13): Enter does not take
 *  them, it closes the popup and makes the new line as usual. */
const SOFT_TYPES = new Set(['word', 'closer']);
export const completionEnter: KeyBinding = {
  key: 'Enter',
  run: (view) => {
    if (completionStatus(view.state) !== 'active') return false;
    if (SOFT_TYPES.has(selectedCompletion(view.state)?.type ?? '')) {
      closeCompletion(view);
      return false;
    }
    return acceptCompletion(view);
  },
};

/** Popup keys (only while it is open; each returns false otherwise, so
 *  vim's Ctrl-n/Ctrl-p/Ctrl-y, Tab indent and Esc behave as usual). */
export const suggestKeys: readonly KeyBinding[] = [
  completionEscape,
  completionEnter,
  ...completionKeymap.filter((b) => b.key !== 'Escape' && b.key !== 'Enter'),
  { key: 'Ctrl-n', run: moveCompletionSelection(true) },
  { key: 'Ctrl-p', run: moveCompletionSelection(false) },
  { key: 'Ctrl-y', run: acceptCompletion },
  { key: 'Tab', run: acceptCompletion },
];

/** Kind glyphs (SPEC-PARTE2 §13: kind icon + label + dim detail). */
const KIND_ICONS: Record<string, string> = {
  note: '¶', heading: 'H', block: '^', media: '▣', tag: '#', callout: '!', lang: '{}', key: ':', snippet: '/', closer: '⇥', word: 'a',
};

/** The editor extension: completion (links + suggestions) + paste. */
export function linkHelper(deps: LinkHelperDeps, opts: LinkHelperOptions = {}): Extension {
  return [
    suppressField,
    Prec.highest(keymap.of(suggestKeys)),
    autocompletion({
      defaultKeymap: false,
      override: [linkCompletionSource(deps), suggestCompletionSource(deps)],
      activateOnTyping: opts.activateOnTyping ?? true,
      // SPEC-PARTE2 §13: the query is debounced ≤ 30 ms.
      activateOnTypingDelay: 30,
      icons: true,
      closeOnBlur: true,
      maxRenderedOptions: 40,
    }),
    pasteLinkHandler(deps),
    noteDropHandler(deps),
    EditorView.theme({
      '.cm-tooltip.cm-tooltip-autocomplete': {
        background: 'var(--color-overlay-bg, var(--color-background))',
        border: '1px solid var(--color-border)',
        borderRadius: '8px',
        boxShadow: '0 12px 32px rgba(0,0,0,0.28)',
        padding: '4px',
        fontFamily: 'var(--font-ui)',
        fontSize: '13px',
      },
      // At most 8 rows visible (SPEC-PARTE2 §13).
      '.cm-tooltip.cm-tooltip-autocomplete > ul': { maxHeight: 'calc(8 * 26px)', fontFamily: 'inherit' },
      '.cm-tooltip.cm-tooltip-autocomplete > ul > completion-section': {
        padding: '4px 8px 2px',
        border: 'none',
        color: 'var(--color-text-dim)',
        fontSize: '11px',
      },
      '.cm-completionIcon': { width: '1.2em', opacity: '1', color: 'var(--color-text-dim)', fontFamily: 'var(--font-mono)', fontSize: '11px', textAlign: 'center', padding: '0' },
      ...Object.fromEntries(Object.entries(KIND_ICONS).map(([k, g]) => [`.cm-completionIcon-${k}:after`, { content: JSON.stringify(g) }])),
      '.cm-tooltip.cm-tooltip-autocomplete > ul > li': {
        padding: '4px 8px',
        height: '26px',
        boxSizing: 'border-box',
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        borderRadius: '5px',
        display: 'flex',
        gap: '10px',
        alignItems: 'baseline',
      },
      '.cm-tooltip-autocomplete ul li[aria-selected]': {
        background: 'var(--color-selected-bg)',
        color: 'var(--color-text)',
      },
      '.cm-completionLabel': { color: 'var(--color-text)' },
      '.cm-completionDetail': {
        marginLeft: 'auto',
        fontStyle: 'normal',
        color: 'var(--color-text-dim)',
        fontFamily: 'var(--font-mono)',
        fontSize: '11px',
      },
      '.cm-completionMatchedText': { textDecoration: 'none', color: 'var(--color-primary)' },
    }),
  ];
}
