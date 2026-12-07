// The P2.1 writes (SPEC-PROJECTS-V2 §3.6, §7.1): `issue.adopt`,
// `issue.release` and `project.set {rules}`. The web has no local books, so
// these are headless writes to the server executor (the Go planners are not
// ported); each is one request = one changeset = one "Desfazer" toast.
// `issue.adopt` is previewed with the executor's own dry run, so the
// `replaced` fields shown before confirming are exactly what a write does.
// Lazy chunk only.

import { offerUndo } from '../headless-undo.ts';
import { P2Error, write } from './p2api.ts';
import { fmt } from '../i18n/core.svelte.ts';
import t from '../i18n/catalog/p21.ts';

export interface AdoptArgs {
  note: string;
  project: string;
  relocate?: boolean;
}

export interface AdoptResult {
  path: string;
  key: string;
  seq?: number;
  rank?: string;
  /** The fields the note had with an invalid value, as they were. */
  replaced?: Record<string, unknown>;
  moved?: boolean;
  conflict?: boolean;
}

const call = (a: AdoptArgs) => ({ op: 'issue.adopt', args: { note: a.note, project: a.project, ...(a.relocate ? { relocate: true } : {}) } });

/** What `issue.adopt` would do (a dry run: nothing is written). */
export async function previewAdopt(vaultID: string, a: AdoptArgs): Promise<AdoptResult> {
  const r = await write(vaultID, [call(a)], undefined, true);
  return (r.results[0]?.result ?? {}) as AdoptResult;
}

/** `issue.adopt`, then the "Desfazer" toast. */
export async function adoptNote(vaultID: string, a: AdoptArgs, onUndone?: () => void): Promise<AdoptResult> {
  const r = await write(vaultID, [call(a)]);
  const res = (r.results[0]?.result ?? {}) as AdoptResult;
  const note = (a.note.split('/').pop() ?? a.note).replace(/\.md$/, '');
  const n = Object.keys(res.replaced ?? {}).length;
  offerUndo(vaultID, r.changeset, fmt(n ? t.adopt.doneReplaced : t.adopt.done, { key: res.key ?? '', note, n }), onUndone);
  return res;
}

/** `issue.release`; a `conflict` (children) comes back as P2Error code `conflict`. */
export async function releaseIssue(vaultID: string, issue: string, o: { orphan?: boolean } = {}, onUndone?: () => void): Promise<void> {
  const r = await write(vaultID, [{ op: 'issue.release', args: { issue, ...(o.orphan ? { orphan: true } : {}) } }]);
  offerUndo(vaultID, r.changeset, fmt(t.release.done, { key: issue }), onUndone);
}

export interface ProjectRules {
  folder?: string;
  template?: string;
  defaults?: Record<string, unknown>;
}

/** `project.set {field: rules}` (null clears). Returns the executor's `rule_warnings`, if any. */
export async function setProjectRules(vaultID: string, project: string, rules: ProjectRules | null, onUndone?: () => void): Promise<string[]> {
  const r = await write(vaultID, [{ op: 'project.set', args: { project, field: 'rules', value: rules } }]);
  offerUndo(vaultID, r.changeset, rules ? t.rules.saved : t.rules.cleared, onUndone);
  return ((r.results[0]?.result as { rule_warnings?: string[] } | undefined)?.rule_warnings ?? []).map(String);
}

/** The rules object out of a project note's frontmatter (anything else reads as none). */
export function rulesOf(fm: Record<string, unknown> | null | undefined): ProjectRules {
  const v = fm?.rules;
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
  const r = v as Record<string, unknown>;
  const out: ProjectRules = {};
  if (typeof r.folder === 'string') out.folder = r.folder;
  if (typeof r.template === 'string') out.template = r.template;
  if (r.defaults && typeof r.defaults === 'object' && !Array.isArray(r.defaults)) out.defaults = { ...(r.defaults as Record<string, unknown>) };
  return out;
}

/** The rules the form builds: empty fields are dropped; null when nothing is left. */
export function buildRules(f: { folder: string; template: string; type: string; status: string; priority: string; labels: string[]; parent: string }): ProjectRules | null {
  const out: ProjectRules = {};
  if (f.folder.trim()) out.folder = f.folder.trim().replace(/^\/+|\/+$/g, '');
  if (f.template.trim()) out.template = f.template.trim();
  const d: Record<string, unknown> = {};
  if (f.type) d.type = f.type;
  if (f.status) d.status = f.status;
  if (f.priority) d.priority = f.priority;
  if (f.labels.length) d.labels = f.labels;
  if (f.parent.trim()) d.parent = f.parent.trim();
  if (Object.keys(d).length) out.defaults = d;
  return Object.keys(out).length ? out : null;
}

/** Client-side shape check of the folder pattern (the server re-validates). */
export function folderPatternOk(p: string): boolean {
  const s = p.trim();
  if (!s) return true;
  if (s.startsWith('/') || /[\\\u0000\r\n]/.test(s) || s.length > 200) return false;
  return s.replace(/^\/+|\/+$/g, '').split('/').every((seg) => seg !== '' && seg !== '.' && seg !== '..' && !seg.startsWith('.'));
}

export { P2Error };
