// Templates, folder rules and task → note on the web (docs/SPEC-TEMPLATES.md
// §6.2). Bound books only: the executor runs every multi-note op
// (note.create with a template or a folder rule, task.promote,
// card.promote, template.list); `template.insert` is planned here on
// the live session's text and applied in one `lumi:op` transaction (one
// undo), its frontmatter keys sent as `note.meta.set`. Lazy chunk.

import { ops as opsCall, getNoteContent, updateNote, isNetworkError, type CreateNoteInput } from '../api.ts';
import { ApiError } from '../types.ts';
import { getBookSettings } from '../dates/settings-api.ts';
import { DEFAULT_TEMPLATES_FOLDER, localNow, matchRule, templatesFolderOf, type FolderRule } from '../ops/template-render.ts';
import type { OpsResponse } from '../ops-wire.ts';
import { fmt, locale } from '../i18n/core.svelte.ts';
import tt from '../i18n/catalog/templates.ts';
import tc from '../i18n/catalog/common.ts';

/** The server's pt-BR message, only while pt-BR is the language. */
const serverPt = (m: string | undefined | null): string | null => (locale() === 'pt-BR' && m ? m : null);

export interface TemplateEntry {
  path: string;
  /** Relative to the templates folder, without extension. */
  name: string;
  kind: 'markdown' | 'board' | 'canvas';
  preview?: string;
}

export interface TemplateList {
  folder: string;
  templates: TemplateEntry[];
  truncated?: boolean;
}

/** The book's template settings (folder + rules). */
export interface TemplateConfig {
  folder: string;
  rules: FolderRule[];
}

const CACHE_MS = 30_000;
const SETTINGS_TIMEOUT_MS = 1_500;
const cache = new Map<string, { at: number; cfg: TemplateConfig }>();

/** The book's `templates.folder` and `rules` (cached 30 s; an older
 *  server without them reads as the defaults). */
export async function templateConfig(vaultID: string, fresh = false): Promise<TemplateConfig> {
  const hit = cache.get(vaultID);
  if (!fresh && hit && Date.now() - hit.at < CACHE_MS) return hit.cfg;
  const { books } = await import('../books.svelte.ts');
  const client = books.clientForVault(vaultID);
  let cfg: TemplateConfig = { folder: DEFAULT_TEMPLATES_FOLDER, rules: [] };
  if (client) {
    try {
      // Never let a slow or unreachable server hold up a create: the
      // executor applies the real rules anyway, so give it 1.5 s.
      const s = await Promise.race([
        getBookSettings(client, vaultID),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('settings timeout')), SETTINGS_TIMEOUT_MS)),
      ]);
      cfg = { folder: templatesFolderOf(s.templates?.folder), rules: (s.rules ?? []) as FolderRule[] };
    } catch {
      // keep the defaults: the executor applies the real rules anyway
      if (hit) cfg = hit.cfg;
    }
  }
  cache.set(vaultID, { at: Date.now(), cfg });
  return cfg;
}

/** After a save in Configurações do livro → Pastas. */
export function setTemplateConfig(vaultID: string, cfg: TemplateConfig): void {
  cache.set(vaultID, { at: Date.now(), cfg });
}

/** Whether a note created in `folder` gets a rule (name, template or kind). */
export function folderHasRule(cfg: TemplateConfig, folder: string): boolean {
  return matchRule(cfg.rules, folder, cfg.folder) >= 0;
}

/** The localized message of a failed op call. */
export function opMessage(e: unknown, fallback: string): string {
  if (isNetworkError(e)) return tt.err.offline;
  if (e instanceof ApiError) {
    if (e.status === 404 || e.status === 501) return tt.err.unsupported;
    return serverPt(e.body?.message_pt) ?? e.message;
  }
  return e instanceof Error && e.message ? e.message : fallback;
}

function firstResult(r: OpsResponse, fallback: string): { result: unknown; steps: NonNullable<OpsResponse['results'][number]['steps']> } {
  const res = r.results[0];
  if (!res?.ok) {
    const err = new Error(serverPt(res?.error?.message_pt) ?? fallback) as Error & { code?: string };
    err.code = res?.error?.code;
    throw err;
  }
  return { result: res.result, steps: res.steps ?? [] };
}

/** `template.list` on the executor. */
export async function listTemplates(vaultID: string, signal?: AbortSignal): Promise<TemplateList> {
  const r = await opsCall(vaultID, [{ op: 'template.list', args: {} }], { signal });
  return firstResult(r, tt.err.list).result as TemplateList;
}

export interface Created {
  /** The new note's id (null when the server did not report it). */
  id: string | null;
  path: string;
  kind?: string;
  template?: string;
  cursor?: number;
  /** The rule's folder when a folder rule named, filled or shaped it. */
  rule?: string;
}

export interface NoteCreateArgs {
  path: string;
  text?: string;
  meta?: Record<string, unknown>;
  template?: string;
  kind?: 'note' | 'board' | 'canvas';
  rules?: boolean;
}

/** `note.create` on the executor (folder rules apply server-side). */
export async function createNote(vaultID: string, args: NoteCreateArgs): Promise<Created> {
  // Offline before it was sent, and all along: nothing left this browser.
  let cut = typeof navigator !== 'undefined' && navigator.onLine === false;
  const back = (): void => void (cut = false);
  if (cut) globalThis.addEventListener?.('online', back);
  const r = await opsCall(vaultID, [{ op: 'note.create', args }])
    .catch((e) => {
      throw e instanceof ApiError && answerLost(e) && !(cut && isNetworkError(e)) ? new Error(tt.err.maybeThere) : e;
    })
    .finally(() => globalThis.removeEventListener?.('online', back));
  const { result, steps } = firstResult(r, tt.err.create);
  const res = result as Omit<Created, 'id'>;
  const st = steps.find((s) => s.create) ?? steps[0];
  return { ...res, id: st?.id ?? null };
}

/** A title as a file name, as POST /notes names it. */
export const stemOf = (title: string): string => title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80).replace(/-$/, '') || 'untitled';

/** A new note at its final path from the first request, at a free name
 *  (the slug of the title, as POST /notes names it). No folder rule: the
 *  caller gives the text. `taken`: the paths known to be in use. */
export async function createInFolder(vaultID: string, folder: string, input: CreateNoteInput, taken: ReadonlySet<string>): Promise<Created> {
  const { title, body = '', kind, frontmatter } = input;
  const stem = stemOf(title);
  for (let i = 1, tries = 1; ; i++) {
    const path = `${folder}/${stem}${i > 1 ? `-${i}` : ''}${kind === 'canvas' ? '.canvas' : '.md'}`;
    if (taken.has(path)) continue;
    const args: NoteCreateArgs = kind === 'canvas' ? { path, kind, rules: false } : { path, text: body, meta: { title, ...frontmatter }, rules: false };
    if (new TextEncoder().encode(JSON.stringify(args)).length > MAX_OPS_BYTES) throw new Error(tt.err.tooLarge);
    let made: Created;
    try {
      made = await createNote(vaultID, args);
    } catch (e) {
      if ((e as { code?: unknown }).code !== 'conflict' || ++tries > 20) throw e;
      continue;
    }
    if (kind === 'canvas' && body) await fillCanvas(vaultID, made.id, body);
    return made;
  }
}

/** The executor takes 1 MiB a request; the rest is for its envelope. */
export const MAX_OPS_BYTES = (1 << 20) - 1024;

/** No word on what the request did: another name could make a second note.
 *  A conflict without the op's own result is not about the path: an earlier
 *  try of this request is still running. */
function answerLost(e: ApiError): boolean {
  if (e.body.results?.length) return false;
  return e.code === 'conflict' || isNetworkError(e) || (e.code === 'unknown' && e.status >= 502 && e.status <= 504);
}

/** `note.create` takes no text for a canvas: the text follows, to the new
 *  note's id. The canvas stays when that fails: after a lost answer it may
 *  hold the text, or someone's edits. */
async function fillCanvas(vaultID: string, id: string | null, body: string): Promise<void> {
  const saved = id && (await updateNote(vaultID, id, { body }).catch(() => null));
  if (!saved) throw new Error(tt.err.canvasText);
}

export interface Promoted {
  id: string | null;
  path: string;
  link: string;
  template?: string;
  changeset?: string;
}

export interface PromoteOpts {
  title?: string;
  folder?: string;
  template?: string;
  linkStyle?: 'markdown' | 'wiki';
}

function promoted(r: OpsResponse, fallback: string): Promoted {
  const { result, steps } = firstResult(r, fallback);
  const res = result as { note: string; link: string; template?: string };
  const st = steps.find((s) => s.create);
  return { id: st?.id ?? null, path: res.note, link: res.link, template: res.template, changeset: r.changeset_id };
}

const clean = (o: PromoteOpts) => {
  const a: Record<string, string> = {};
  if (o.title) a.title = o.title;
  if (o.folder) a.folder = o.folder;
  if (o.template) a.template = o.template;
  return a;
};

/** `task.promote`: the task at `task` (a line address) in note `note` (a
 *  book path) becomes a note. */
export async function promoteTask(vaultID: string, note: string, task: unknown, o: PromoteOpts = {}): Promise<Promoted> {
  const r = await opsCall(vaultID, [{ op: 'task.promote', args: { note, task, ...clean(o) } }], { linkStyle: o.linkStyle });
  return promoted(r, tt.err.promoteTask);
}

/** `card.promote` with an optional template. */
export async function promoteCard(vaultID: string, board: string, card: unknown, o: PromoteOpts = {}): Promise<Promoted> {
  const r = await opsCall(vaultID, [{ op: 'card.promote', args: { board, card, ...clean(o) } }], { linkStyle: o.linkStyle });
  return promoted(r, tt.err.promoteCard);
}

/** The task line address under `offset` in `text`, or null. */
export async function taskAddrAt(text: string, offset: number): Promise<unknown | null> {
  const { scanMarkdown, isTask, lineAddrOf } = await import('../ops/markdown-ops.ts');
  const ls = scanMarkdown(text);
  for (let i = 0; i < ls.length; i++) {
    const l = ls[i];
    if (offset >= l.start && offset <= l.cEnd) return isTask(l) ? lineAddrOf(ls, i, isTask) : null;
  }
  return null;
}

// ---- template.insert (live) -----------------------------------------------------

/** What template.insert needs from the live editor. */
export interface InsertTarget {
  vaultID: string;
  noteID: string;
  notePath: string;
  /** The note's current frontmatter (external mode). */
  noteMeta: Record<string, unknown> | null;
  /** The live text and the caret (UTF-16). */
  text: string;
  cursor: number;
  bookName: string;
  cfg: TemplateConfig;
  /** The template note's id in the book. */
  templateID: string;
  template: TemplateEntry;
}

export interface InsertPlan {
  edits: { from: number; to: number; insert: string }[];
  meta?: Record<string, unknown>;
  cursor?: number;
}

/** Plans `template.insert` at the caret (reads the template). */
export async function planInsert(t: InsertTarget): Promise<InsertPlan> {
  const [{ runOp }, { todayLocal }] = await Promise.all([import('../ops/run.ts'), import('../dates/when.ts')]);
  const tc = await getNoteContent(t.vaultID, t.templateID);
  const r = runOp('template.insert', t.text, { template: t.template.path, at: { cursor: t.cursor } }, {
    kind: 'markdown',
    path: t.notePath,
    meta: t.noteMeta,
    today: todayLocal(),
    now: localNow(),
    book: t.bookName,
    templates: { folder: t.cfg.folder },
    template: { path: t.template.path, text: tc.body ?? '', meta: tc.frontmatter ?? null },
  });
  if (!r.ok) throw new Error(r.error.message_pt);
  const res = (r.out.result ?? {}) as { cursor?: number };
  return { edits: r.out.edits, meta: r.out.meta?.set, cursor: res.cursor };
}

/** Sends template frontmatter keys the note lacked (`note.meta.set`). */
export async function sendMeta(vaultID: string, noteID: string, set: Record<string, unknown>): Promise<void> {
  const r = await opsCall(vaultID, [{ op: 'note.meta.set', note: noteID, args: { set } }]);
  firstResult(r, tt.err.meta);
}

// ---- example templates ----------------------------------------------------------

export interface ExampleTemplate {
  name: string;
  text: string;
  meta: Record<string, unknown>;
}

/** "Criar modelos de exemplo": Diário, Reunião, Projeto, Issue. */
export const EXAMPLE_TEMPLATES: readonly ExampleTemplate[] = [
  {
    name: 'Diário',
    meta: { tags: ['diário'] },
    text: '# {{date:dddd, D [de] MMMM [de] YYYY}}\n\n## Tarefas\n\n- [ ] {{cursor}}\n\n## Notas\n',
  },
  {
    name: 'Reunião',
    meta: { tags: ['reunião'] },
    text: '# {{title}}\n\n- Data: {{date:DD/MM/YYYY}} {{time}}\n- Participantes: {{cursor}}\n\n## Pauta\n\n## Decisões\n\n## Próximos passos\n\n- [ ] \n',
  },
  {
    name: 'Projeto',
    meta: { status: 'ativo', start: '{{date}}', tags: ['projeto'] },
    text: '# {{title}}\n\n## Objetivo\n\n{{cursor}}\n\n## Tarefas\n\n- [ ] \n\n## Referências\n',
  },
  {
    name: 'Issue',
    meta: { status: 'aberta', tags: ['issue'] },
    text: '# {{title}}\n\nOrigem: {{source}}\n\n## Contexto\n\n{{task}}{{cursor}}\n\n## Passos\n\n- [ ] \n\n## Resultado\n',
  },
];

/** Creates the example templates the folder lacks; returns how many. */
export async function createExampleTemplates(vaultID: string, folder: string, existing: ReadonlySet<string>): Promise<number> {
  let n = 0;
  for (const t of EXAMPLE_TEMPLATES) {
    const path = `${folder}/${t.name}.md`;
    if (existing.has(path)) continue;
    await createNote(vaultID, { path, text: t.text, meta: t.meta, rules: false });
    n++;
  }
  return n;
}

// ---- agenda items ---------------------------------------------------------------

/** "Transformar em nota" for an agenda / Início / calendar item: a task
 *  through task.promote, a card through card.promote (folder rules pick
 *  the folder and template). */
export async function promoteAgendaItem(
  vaultID: string,
  it: { kind: string; note: string; addr?: unknown },
  linkStyle?: 'markdown' | 'wiki',
): Promise<Promoted> {
  if (it.kind === 'task') return promoteTask(vaultID, it.note, it.addr, { linkStyle });
  if (it.kind === 'card') return promoteCard(vaultID, it.note, it.addr, { linkStyle });
  throw new Error(tt.err.onlyTasks);
}

/** Whether an agenda item can become a note. */
export function promotable(it: { kind: string; addr?: unknown }): boolean {
  return (it.kind === 'task' || it.kind === 'card') && !!it.addr;
}

/** promoteAgendaItem with the toast every view shows: "Virou nota: …"
 *  with Abrir (and Desfazer when the executor wrote a changeset). */
export async function promoteItemWithToast(
  vaultID: string,
  it: { kind: string; note: string; addr?: unknown },
  open: (noteID: string) => void,
  onChanged?: () => void,
): Promise<boolean> {
  const [{ toasts }, { notes }, { books }, { editorSettings }] = await Promise.all([
    import('../toasts.svelte.ts'),
    import('../notes.svelte.ts'),
    import('../books.svelte.ts'),
    import('../editor-settings.svelte.ts'),
  ]);
  if (books.isReadOnly(vaultID)) {
    toasts.push(tt.readOnlyBook, 'warn');
    return false;
  }
  try {
    const p = await promoteAgendaItem(vaultID, it, editorSettings.value.linkFormat);
    onChanged?.();
    const actions = [
      {
        label: tc.action.open,
        run: () => {
          const go = (id: string | undefined | null) => id && open(id);
          if (p.id) return go(p.id);
          void notes.refresh().then(() => go(notes.list.find((x) => x.path === p.path)?.id));
        },
      },
    ];
    if (p.changeset) {
      const cs = p.changeset;
      actions.push({ label: tc.action.undo, run: () => void import('../headless-undo.ts').then((h) => h.undoChangeset(vaultID, cs, onChanged)) });
    }
    toasts.push(fmt(tt.became, { path: p.path }), 'info', 8000, actions);
    return true;
  } catch (e) {
    toasts.push(opMessage(e, tt.err.promote), 'warn');
    return false;
  }
}
