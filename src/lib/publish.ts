// M3 public publishing (docs/SPEC-ESPELHO-SELADO.md): consent copy and
// scope helpers for the mirror invite, and the per-note flag.

import { fmt } from './i18n/core.svelte.ts';
import tp from './i18n/catalog/publish.ts';

export type PublishScopeChoice = 'flagged' | 'all' | 'folder';

/** Wire scope, or null when "folder" has no usable prefix. */
export function publishScope(choice: PublishScopeChoice, folder: string): string | null {
  if (choice !== 'folder') return choice;
  const f = folder.trim().replace(/^\/+/, '');
  if (!f || f.includes('..')) return null;
  return `folder:${f.endsWith('/') ? f : f + '/'}`;
}

/** The consent the owner must accept before a publishing invite. */
export function publishConsentText(scope: string, index: boolean): string {
  const what =
    scope === 'all' ? tp.whatAll : scope.startsWith('folder:') ? fmt(tp.whatFolder, { folder: scope.slice(7) }) : tp.whatFlagged;
  return fmt(tp.consent, { what }) + (index ? tp.index : tp.noIndex);
}

/** Whether the per-note "Publicar" toggle applies (markdown only). */
export function canTogglePublish(o: { path?: string; kind?: string | null; canEdit: boolean }): boolean {
  if (!o.canEdit) return false;
  if (o.kind === 'canvas' || /\.canvas$/i.test(o.path ?? '')) return false;
  return true;
}

export function isPublished(frontmatter: Record<string, unknown> | null | undefined): boolean {
  return frontmatter?.publish === true;
}
