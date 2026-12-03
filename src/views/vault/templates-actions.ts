// The bodies of the shell's template actions (templates.svelte.ts keeps
// only the dialog state and thin wrappers in the shell chunk): create from
// a template, insert at the caret, task → note, toggle a task. Lazy.

import { tick } from 'svelte';
import { vaults } from '../../lib/vaults.svelte.ts';
import { notes } from '../../lib/notes.svelte.ts';
import { books } from '../../lib/books.svelte.ts';
import { editorSettings } from '../../lib/editor-settings.svelte.ts';
import { toasts } from '../../lib/toasts.svelte.ts';
import * as L from '../../lib/templates/templates.ts';
import type { Workspace } from './workspace.svelte.ts';
import type { TemplateEntry } from '../../lib/templates/templates.ts';

export async function create(ws: Workspace, vid: string, folder: string, name: string, t: TemplateEntry | null): Promise<string | null> {
  const path = (folder ? folder.replace(/\/+$/, '') + '/' : '') + name;
  try {
    const c = await L.createNote(vid, { path, ...(t ? { template: t.path } : {}) });
    await notes.refresh();
    const id = c.id ?? notes.list.find((x) => x.path === c.path)?.id ?? null;
    if (!id) {
      ws.flash(`Nota criada: ${c.path}`);
      return null;
    }
    ws.flash(c.rule != null ? `Nota criada em ${c.path} (regra da pasta ${c.rule || 'raiz'}).` : `Nota criada: ${c.path}`);
    if (c.cursor != null && c.cursor >= 0 && (c.kind ?? 'markdown') === 'markdown') void editAt(ws, id, c.cursor);
    else ws.openNote(id);
    return null;
  } catch (e) {
    return L.opMessage(e, 'Não foi possível criar a nota.');
  }
}

/** Opens `id` in the editor with the caret at `cursor` (UTF-16 in
 *  the body), once the editor mounts. */
async function editAt(ws: Workspace, id: string, cursor: number): Promise<void> {
  await ws.edit.editNote(id);
  for (let i = 0; i < 80; i++) {
    const v = ws.edit.editorRef?.editorView();
    if (v && ws.edit.session?.noteID === id && ws.edit.session.synced) {
      await tick();
      const pos = Math.max(0, Math.min(cursor, v.state.doc.length));
      v.dispatch({ selection: { anchor: pos }, scrollIntoView: true });
      v.focus();
      return;
    }
    await new Promise((r) => setTimeout(r, 50));
  }
}

export async function insert(ws: Workspace, vid: string, t: TemplateEntry): Promise<string | null> {
  const s = ws.edit.session;
  const view = ws.edit.editorRef?.editorView();
  if (!s || !s.editable || !view) return 'O editor fechou: abra a nota de novo.';
  const note = notes.list.find((n) => n.id === s.noteID);
  const tplNote = notes.list.find((n) => (n.path || n.id + '.md') === t.path);
  if (!tplNote) return `Modelo não encontrado: ${t.path}`;
  const cfg = await L.templateConfig(vid);
  const meta = notes.selectedID === s.noteID && notes.content?.id === s.noteID ? notes.content.frontmatter : null;
  try {
    const plan = await L.planInsert({
      vaultID: vid,
      noteID: s.noteID,
      notePath: note?.path ?? '',
      noteMeta: meta ?? (await import('../../lib/api.ts').then((a) => a.getNoteContent(vid, s.noteID)).then((c) => c.frontmatter).catch(() => null)),
      text: s.ytext.toString(),
      cursor: view.state.selection.main.head,
      bookName: vaults.selected?.name ?? '',
      cfg,
      templateID: tplNote.id,
      template: t,
    });
    const { applyAsOp } = await import('../../lib/editor-boot.ts');
    if (s.isDestroyed || !s.editable) return 'O editor fechou: abra a nota de novo.';
    applyAsOp(s, plan.edits);
    await tick();
    if (plan.cursor != null) {
      const v = ws.edit.editorRef?.editorView();
      if (v) {
        v.dispatch({ selection: { anchor: Math.min(plan.cursor, v.state.doc.length) }, scrollIntoView: true });
        v.focus();
      }
    }
    if (plan.meta && Object.keys(plan.meta).length) {
      try {
        await L.sendMeta(vid, s.noteID, plan.meta);
      } catch (e) {
        ws.flash(L.opMessage(e, 'O cabeçalho do modelo não foi gravado.'), 'warn');
      }
    }
    ws.flash(`Modelo inserido: ${t.name}`);
    return null;
  } catch (e) {
    return L.opMessage(e, 'Não foi possível inserir o modelo.');
  }
}

/** The live text and caret of the open editor, or a flash. */
function caret(ws: Workspace): { text: string; at: number; noteID: string; path: string } | null {
  const s = ws.edit.session;
  const v = ws.edit.editorRef?.editorView();
  if (!ws.edit.mode || !s || !v) {
    ws.flash('Abra a nota no editor e ponha o cursor numa tarefa.', 'warn');
    return null;
  }
  const n = notes.list.find((x) => x.id === s.noteID);
  return { text: s.ytext.toString(), at: v.state.selection.main.head, noteID: s.noteID, path: n?.path ?? '' };
}

/** `Space t n`: the task under the caret becomes a note. */
export async function promoteAtCursor(ws: Workspace, vid: string): Promise<void> {
  const c = caret(ws);
  if (!c) return;
  const addr = await L.taskAddrAt(c.text, c.at);
  if (!addr) return ws.flash('O cursor não está numa tarefa (- [ ] …).', 'warn');
  await promote(ws, vid, c.path, addr);
}

/** task.promote of a task anywhere (agenda, Início, calendar). */
export async function promote(ws: Workspace, vid: string, notePath: string, addr: unknown, opts: { title?: string; template?: string } = {}): Promise<boolean> {
  if (books.isReadOnly(vid)) {
    ws.flash('Somente leitura: você não pode alterar este livro.', 'warn');
    return false;
  }
  try {
    const p = await L.promoteTask(vid, notePath, addr, { ...opts, linkStyle: editorSettings.value.linkFormat });
    announce(ws, vid, p);
    return true;
  } catch (e) {
    ws.flash(L.opMessage(e, 'Não foi possível transformar a tarefa em nota.'), 'warn');
    return false;
  }
}

function announce(ws: Workspace, vid: string, p: { id: string | null; path: string; changeset?: string }): void {
  void notes.refresh();
  const open = () => {
    const id = p.id ?? notes.list.find((x) => x.path === p.path)?.id;
    if (id && vaults.selectedID === vid) ws.openNote(id);
  };
  const actions = [{ label: 'Abrir', run: open }];
  if (p.changeset) {
    const cs = p.changeset;
    actions.push({ label: 'Desfazer', run: () => void import('../../lib/headless-undo.ts').then((h) => h.undoChangeset(vid, cs)) });
  }
  toasts.push(`Virou nota: ${p.path}`, 'info', 8000, actions);
}

/** `Space t t`: toggle the task under the caret (one undo). */
export async function toggleAtCursor(ws: Workspace): Promise<void> {
  const c = caret(ws);
  const s = ws.edit.session;
  if (!c || !s?.editable) return;
  const addr = await L.taskAddrAt(c.text, c.at);
  if (!addr) return ws.flash('O cursor não está numa tarefa.', 'warn');
  const [{ runOp }, { applyAsOp }, { todayLocal }, { taskStatuses }] = await Promise.all([import('../../lib/ops/run.ts'), import('../../lib/editor-boot.ts'), import('../../lib/dates/when.ts'), import('../../lib/task-statuses.svelte.ts')]);
  const r = runOp('task.toggle', s.ytext.toString(), { task: addr }, { kind: 'markdown', today: todayLocal(), task_statuses: taskStatuses.ctx(s.vaultID) });
  if (!r.ok) return ws.flash(r.error.message_pt, 'warn');
  applyAsOp(s, r.out.edits);
}
