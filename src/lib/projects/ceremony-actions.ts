// The Scrum helpers' actions (see ceremonies.ts): create the default
// templates, the project's Daily and the sprint review. Lazy chunk only.

import { getNoteContent } from '../api.ts';
import { notes } from '../notes.svelte.ts';
import { editorSettings } from '../editor-settings.svelte.ts';
import { todayLocal } from '../dates/when.ts';
import { createNoteAt, listIssues } from './api.ts';
import { dailyBlock, defaultTemplates, doneBlock, fillMarker, renderCeremony, TEMPLATE_DIR, DAILY_TEMPLATE, REVIEW_TEMPLATE } from './ceremonies.ts';
import { loadSprint, sprintName } from './sprint-data.ts';
import { noteIDOf, type ProjectStore } from './store.svelte.ts';

/** Creates the missing default templates; returns how many were created. */
export async function createDefaultTemplates(vaultID: string): Promise<number> {
  let n = 0;
  for (const [path, text] of Object.entries(defaultTemplates())) {
    if (noteIDOf(path)) continue;
    await createNoteAt(vaultID, path, text);
    n++;
  }
  if (n) await notes.refresh();
  return n;
}

async function templateText(vaultID: string, name: string, fallback: string): Promise<string> {
  const id = noteIDOf(`${TEMPLATE_DIR}/${name}.md`);
  if (!id) return fallback;
  try {
    const c = await getNoteContent(vaultID, id);
    return (c as { body?: string }).body ?? fallback;
  } catch {
    return fallback;
  }
}

/** Opens (creating when missing) today's Daily of the project. Returns the note id. */
export async function openDaily(store: ProjectStore): Promise<{ id: string; created: boolean } | { error: string }> {
  const today = todayLocal();
  const path = `${store.dir ? store.dir + '/' : ''}Daily/${today}.md`;
  const have = noteIDOf(path);
  if (have) return { id: have, created: false };
  const cur = store.status?.current;
  const style = editorSettings.value.linkFormat;
  let block = '_Nenhum sprint em andamento._';
  if (cur) {
    const issues = await listIssues(store.vaultID, store.path!, { sprint: cur });
    const sp = await loadSprint(store.vaultID, cur, issues).catch(() => null);
    const blocked = new Set<string>();
    for (const c of sp?.cards ?? []) {
      const s = c.card.status;
      if (c.issue && s && (s.symbol === '!' || s.symbol === '?' || s.modifier === '!' || s.modifier === '?')) blocked.add(c.issue.path);
    }
    block = dailyBlock(path, issues, today, blocked, style);
  }
  const tpl = await templateText(store.vaultID, 'Daily', DAILY_TEMPLATE);
  const text = fillMarker(renderCeremony(tpl, { title: today, date: today, project: store.current?.title ?? store.dir, sprint: cur ? sprintName(cur) : '—' }), 'lumi:daily', block);
  await createNoteAt(store.vaultID, path, text);
  await notes.refresh();
  const id = noteIDOf(path);
  return id ? { id, created: true } : { error: 'A nota foi criada, mas ainda não apareceu na lista.' };
}

/** Creates (or opens) the review note of a sprint. */
export async function openReview(store: ProjectStore, sprint: string): Promise<{ id: string; created: boolean } | { error: string }> {
  const name = sprintName(sprint);
  const path = `${store.dir ? store.dir + '/' : ''}Revisões/${name} Revisão.md`;
  const have = noteIDOf(path);
  if (have) return { id: have, created: false };
  const issues = await listIssues(store.vaultID, store.path!, { sprint });
  const today = todayLocal();
  const tpl = await templateText(store.vaultID, 'Revisão', REVIEW_TEMPLATE);
  const text = fillMarker(renderCeremony(tpl, { title: `${name} Revisão`, date: today, project: store.current?.title ?? store.dir, sprint: name }), 'lumi:sprint-done', doneBlock(path, issues, editorSettings.value.linkFormat));
  await createNoteAt(store.vaultID, path, text);
  await notes.refresh();
  const id = noteIDOf(path);
  return id ? { id, created: true } : { error: 'A nota foi criada, mas ainda não apareceu na lista.' };
}
