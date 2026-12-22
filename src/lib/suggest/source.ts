// CodeMirror side of the editor suggestions (SPEC-PARTE2 §13). Lazily
// imported by link-helper.ts at the first line that looks like a
// trigger, so the providers and the book index stay out of the editor
// chunk. Builds the provider input from the editor state (line text,
// code / fence / frontmatter context), keeps the book index fresh at
// idle priority and turns an accepted item into ONE minimal ranged edit.

import type { EditorState } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';
import { startCompletion, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import type { NoteSummary } from '../types.ts';
import { suggest, ALL_PROVIDERS, SOFT_KINDS, type IndexView, type LangInfo, type ProviderFlags, type SuggestInput, type SuggestItem, type SuggestResult } from './providers.ts';
import { minimalChange } from './accept.ts';
import { BookIndex, crawl, indexOne, staleNotes, type Counted, type FetchedNote } from './book-index.ts';
import { pathKind, scanNote } from './scan.ts';
import { suggestHint } from './hint.ts';
import { isSuppressed, softAnchor } from './suppress.ts';
import { getNoteContent } from '../api.ts';

export interface SuggestDeps {
  vaultID: () => string | null;
  notes: () => readonly NoteSummary[];
  selfID: () => string | null;
  notePath: () => string;
  /** Code languages the renderer highlights (@codemirror/language-data). */
  languages: () => readonly LangDesc[];
  /** Suggestions v2 sub-toggles (default: all on). */
  providers?: () => ProviderFlags;
  /** "Formato dos links" (default markdown). */
  linkFormat?: () => import('../link-format.ts').LinkFormat;
  /** `/content` of a note of the open book (default: the API). */
  fetch?: (vaultID: string, noteID: string) => Promise<FetchedNote>;
  /** The book's files (default: the files API's cached list). */
  files?: (vaultID: string) => Promise<readonly string[]>;
}

export interface LangDesc {
  name: string;
  alias: readonly string[];
}

const LANG_TOKEN = /^[a-z0-9_+#.-]+$/;
const langCache = new WeakMap<readonly LangDesc[], LangInfo[]>();

/** Fence tokens for the language list: the lowercased name when it is a
 *  valid info-string token (`c++`, `javascript`), else the first alias. */
export function langInfos(list: readonly LangDesc[]): LangInfo[] {
  let out = langCache.get(list);
  if (out) return out;
  out = [];
  for (const l of list) {
    const ids = [l.name.toLowerCase(), ...l.alias.map((a) => a.toLowerCase())];
    const token = ids.find((t) => LANG_TOKEN.test(t));
    if (token) out.push({ token, name: l.name, ids });
  }
  langCache.set(list, out);
  return out;
}

const fetchContent = (vaultID: string, noteID: string): Promise<FetchedNote> => getNoteContent(vaultID, noteID);

const fetchFiles = async (vaultID: string): Promise<string[]> => (await (await import('../attachments/store.ts')).fileStore().files(vaultID)).map((f) => f.path);

/** How long the list waits for the book's files (cached after that). */
const FILES_MS = 600;

/** The files `![[` offers, by book path: the book's own list; until it is
 *  here, the ones its notes name (a name alone does not say the folder). */
async function mediaOf(vaultID: string, index: BookIndex, deps: SuggestDeps): Promise<readonly string[]> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((r) => (timer = setTimeout(() => r(null), FILES_MS)));
  const files = await Promise.race([(deps.files ?? fetchFiles)(vaultID).catch(() => null), late]);
  clearTimeout(timer);
  return files?.filter(pathKind) ?? index.media().filter((p) => p.includes('/'));
}

// ---- input from the editor state ----------------------------------------------

const FM_MAX_LINES = 200;

/** Lines of the leading frontmatter above the cursor line, or null when
 *  the cursor is not inside it. */
export function frontmatterAbove(state: EditorState, pos: number): string[] | null {
  const doc = state.doc;
  if (doc.line(1).text.trimEnd() !== '---') return null;
  const n = doc.lineAt(pos).number;
  if (n < 2 || n > FM_MAX_LINES) return null;
  const out: string[] = [];
  for (let i = 2; i < n; i++) {
    const t = doc.line(i).text;
    if (t.trimEnd() === '---' || t.trimEnd() === '...') return null;
    out.push(t);
  }
  return out;
}

/** Code context of the cursor from the markdown syntax tree. */
export function codeContext(state: EditorState, pos: number): { inCode: boolean; closingFence: boolean } {
  const line = state.doc.lineAt(pos);
  for (let node: ReturnType<ReturnType<typeof syntaxTree>['resolveInner']> | null = syntaxTree(state).resolveInner(pos, -1); node; node = node.parent) {
    if (node.name === 'FencedCode' || node.name === 'CodeBlock') {
      const first = state.doc.lineAt(node.from).number === line.number;
      return first ? { inCode: false, closingFence: false } : { inCode: true, closingFence: state.doc.lineAt(node.to).number === line.number };
    }
    if (node.name === 'InlineCode' || node.name === 'CodeText') return { inCode: true, closingFence: false };
  }
  return { inCode: false, closingFence: false };
}

export function inputAt(state: EditorState, pos: number, explicit: boolean, providers: ProviderFlags = ALL_PROVIDERS): SuggestInput {
  const line = state.doc.lineAt(pos);
  return {
    before: line.text.slice(0, pos - line.from),
    after: line.text.slice(pos - line.from),
    pos,
    ...codeContext(state, pos),
    fmAbove: frontmatterAbove(state, pos),
    explicit,
    providers,
  };
}

// ---- book index ----------------------------------------------------------------

let book: { vaultID: string; index: BookIndex } | null = null;
let crawling = false;
let lastCrawl = 0;
let liveDoc: unknown = null;
const CRAWL_EVERY_MS = 5_000;

function indexFor(vaultID: string): BookIndex {
  if (book?.vaultID !== vaultID) {
    book = { vaultID, index: new BookIndex() };
    liveDoc = null;
    lastCrawl = 0;
  }
  return book.index;
}

/** The book's tags as indexed so far (typed properties, SPEC-PROPRIEDADES
 *  §3); empty for another book or before any editor indexed it. */
export function indexedTags(vaultID: string): readonly Counted[] {
  return book?.vaultID === vaultID ? book.index.tags() : [];
}

/** The book's frontmatter keys as indexed so far (the `a` key box). */
export function indexedKeys(vaultID: string): readonly Counted[] {
  return book?.vaultID === vaultID ? book.index.fmKeys() : [];
}

/** Drop the index (sign-out, book closed). */
export function forgetIndex(): void {
  clearTimeout(forgetTimer);
  book = null;
  liveDoc = null;
}

/** An editor closed: drop the index unless one reopens soon (pane
 *  switches keep it; leaving the book or signing out does not). */
export const FORGET_AFTER_MS = 30_000;
let forgetTimer: ReturnType<typeof setTimeout> | undefined;
export function scheduleForget(): void {
  clearTimeout(forgetTimer);
  forgetTimer = setTimeout(forgetIndex, FORGET_AFTER_MS);
}

const idle = (): Promise<void> =>
  new Promise((r) => {
    const ric = (globalThis as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    if (ric) ric(() => r(), { timeout: 2000 });
    else setTimeout(r, 50);
  });

/** Refresh the open note's facts and crawl stale notes, at idle. */
function refresh(state: EditorState, deps: SuggestDeps): void {
  const vaultID = deps.vaultID();
  if (!vaultID) return;
  const index = indexFor(vaultID);
  const self = deps.selfID();
  if (self && liveDoc !== state.doc) {
    liveDoc = state.doc;
    const doc = state.doc;
    const skip = doc.lineAt(state.selection.main.head).number - 1;
    void idle().then(() => {
      if (book?.index !== index || liveDoc !== doc) return;
      index.setLive(self, scanNote(doc.toString(), deps.notePath(), skip));
      if ((deps.providers?.() ?? ALL_PROVIDERS).words) index.buildWords(self);
    });
  }
  if (crawling || Date.now() - lastCrawl < CRAWL_EVERY_MS) return;
  const list = deps.notes();
  index.retain(new Set(list.map((n) => n.id)));
  const todo = staleNotes(index, list, self);
  lastCrawl = Date.now();
  if (!todo.length) return;
  crawling = true;
  void crawl(index, todo, {
    fetch: (id) => (deps.fetch ?? fetchContent)(vaultID, id),
    idle,
    alive: () => book?.index === index,
  }).finally(() => {
    crawling = false;
    lastCrawl = Date.now();
    if ((deps.providers?.() ?? ALL_PROVIDERS).words && book?.index === index) void idle().then(() => index.buildWords(deps.selfID()));
  });
}

function view(index: BookIndex, deps: SuggestDeps, media: readonly string[]): IndexView {
  return {
    notes: deps.notes,
    selfID: deps.selfID,
    tags: () => index.tags(),
    fmKeys: () => index.fmKeys(),
    media: () => media,
    headings: (id) => index.facts(id)?.headings ?? null,
    blocks: (id) => index.facts(id)?.blocks ?? null,
    languages: () => langInfos(deps.languages()),
    words: () => index.words(),
    linkFormat: () => deps.linkFormat?.() ?? 'markdown',
  };
}

// ---- completion ----------------------------------------------------------------

/** Apply an accepted item as one minimal ranged edit. */
export function applyItem(v: EditorView, item: SuggestItem, from: number, to: number): void {
  if (item.extend) {
    from = Math.max(0, from - item.extend.before);
    to = Math.min(v.state.doc.length, to + item.extend.after);
  }
  const old = v.state.sliceDoc(from, to);
  const end = from + (item.caret ?? item.insert.length);
  const ch = minimalChange(old, from, item.insert);
  v.dispatch({
    ...(ch ? { changes: ch } : {}),
    selection: { anchor: end },
    userEvent: 'input.complete',
  });
  // `/wikilink`, `/image`: the `[[` / `![[` provider takes over.
  if (item.reopen) setTimeout(() => startCompletion(v), 0);
}

function toResult(r: SuggestResult): CompletionResult {
  return {
    from: r.from,
    to: r.to,
    filter: false,
    options: r.items.map<Completion>((it, i) => {
      const c: Completion = {
        label: it.label,
        detail: it.detail,
        type: it.kind,
        // Soft rows sort after the note picker's when both answer
        // (`[label](dest` lists notes and "Fechar )").
        boost: SOFT_KINDS.has(it.kind) ? -50 - i : -i,
        section: r.section,
        // CodeMirror passes our from/to mapped through any edit since.
        apply: (v, _c, from, to) => applyItem(v, it, from, to),
      };
      if (r.anchor != null && SOFT_KINDS.has(it.kind)) softAnchor.set(c, { kind: it.kind as 'word' | 'closer', anchor: r.anchor });
      return c;
    }),
  };
}

export async function runSuggest(ctx: CompletionContext, deps: SuggestDeps): Promise<CompletionResult | null> {
  const vaultID = deps.vaultID();
  if (!vaultID) return null;
  const providers = deps.providers?.() ?? ALL_PROVIDERS;
  const inp = inputAt(ctx.state, ctx.pos, ctx.explicit, providers);
  if (!inp.fmAbove && !suggestHint(inp.before, providers)) return null;
  clearTimeout(forgetTimer);
  const index = indexFor(vaultID);
  refresh(ctx.state, deps);
  const media = inp.before.includes('![[') ? await mediaOf(vaultID, index, deps) : [];
  if (ctx.aborted) return null;
  let r = suggest(inp, view(index, deps, media));
  if (r?.needs) {
    const note = deps.notes().find((n) => n.id === r!.needs);
    if (!note) return null;
    if (note.id === deps.selfID()) index.setLive(note.id, scanNote(ctx.state.doc.toString(), deps.notePath()));
    else await indexOne(index, note, (id) => (deps.fetch ?? fetchContent)(vaultID, id));
    if (ctx.aborted) return null;
    r = suggest(inp, view(index, deps, media));
    if (!r || r.needs) return null;
  }
  if (!r || !r.items.length) return null;
  const kind = r.items[0].kind;
  if (r.anchor != null && (kind === 'word' || kind === 'closer') && isSuppressed(ctx.state, kind, r.anchor)) return null;
  return toResult(r);
}
