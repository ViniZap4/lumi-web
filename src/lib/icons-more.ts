// The rest of the per-type glyphs (SPEC-NAVEGACAO §6): issue types,
// attachments, views, links… A lazy chunk: components/NoteIcon.svelte
// loads it the first time one of these ids is drawn.
import type { IconDef, IconId } from './icons.ts';

const PAGE = 'M4.5 2h4.6L12 4.9v8.6a.5.5 0 0 1-.5.5h-7a.5.5 0 0 1-.5-.5v-11a.5.5 0 0 1 .5-.5z';

export const ICONS_MORE: Partial<Record<IconId, IconDef>> = {
  'note.daily': { path: 'M3 4.5h10v8.5H3z M3 7.2h10 M5.5 2.8v2.6 M10.5 2.8v2.6 M6 10h.01 M8 10h.01' },
  'note.template': { path: 'M6 2.5h5.5v8H6z M4 5v8.5h5.5' },
  project: { path: 'M8 2.5 13.5 5.5 8 8.5 2.5 5.5z M2.5 8.5 8 11.5l5.5-3 M2.5 11.2 8 14.2l5.5-3' },
  'project.overview': { path: 'M2.5 2.5h4.5v4.5H2.5z M9 2.5h4.5v4.5H9z M2.5 9h4.5v4.5H2.5z M9 9h4.5v4.5H9z' },
  'issue.epic': { path: 'M4 2.5v11 M4 3h7l-1.5 2.5L11 8H4' },
  'issue.feature': { path: 'M7.5 2.5l1.3 3.4 3.4 1.3-3.4 1.3-1.3 3.4-1.3-3.4-3.4-1.3 3.4-1.3z M12.5 10.5v3 M11 12h3' },
  'issue.task': { path: 'M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11z M5.5 8.2l1.8 1.8 3.2-3.6' },
  'issue.bug': { path: 'M8 5a2.5 2.5 0 0 1 2.5 2.5v2.2a2.5 2.5 0 0 1-5 0V7.5A2.5 2.5 0 0 1 8 5z M8 5V3.5 M6 3l1 1.5 M10 3 9 4.5 M5.5 8H3 M10.5 8H13 M5.7 10.8 3.8 12.2 M10.3 10.8l1.9 1.4 M8 6.8v5' },
  'issue.chore': { path: 'M10.5 2.5a3 3 0 0 0-2.8 4L2.8 11.4a1.2 1.2 0 0 0 1.8 1.8L9.5 8.3a3 3 0 0 0 4-2.8l-2 2-1.8-.5-.5-1.8z' },
  // Dashed only when the type is unregistered (NoteIcon `dash`, SPEC-CORES-TIPOS §5).
  'issue.unknown': { path: 'M8 2.5a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11z' },
  cycle: { path: 'M12.5 6a4.7 4.7 0 0 0-8.6-1.3 M3.5 2.8v2.2h2.2 M3.5 10a4.7 4.7 0 0 0 8.6 1.3 M12.5 13.2V11h-2.2' },
  release: { path: 'M2.5 8.2V3.5a1 1 0 0 1 1-1h4.7l5.3 5.3-5.7 5.7z M5.6 5.6h.01' },
  'view.table': { path: 'M2.5 3.5h11v9h-11z M2.5 6.5h11 M2.5 9.5h11 M6.5 3.5v9' },
  'view.calendar': { path: 'M2.5 4h11v9.5h-11z M2.5 7h11 M5.5 2.5V5 M10.5 2.5V5 M5 9.5h2 M9 9.5h2' },
  sheet: { path: 'M2.5 3h9v9h-9z M2.5 6h9 M2.5 9h9 M6 3v9 M13 10.5v3 M11.5 12h3' },
  slides: { path: 'M2.5 3.5h11v7h-11z M6 13.5h4 M8 10.5v3' },
  'attachment.image': { path: 'M2.5 3h11v10h-11z M2.5 11l3.5-3.5 3 3 2-2 2.5 2.5 M10.5 6.2h.01' },
  'attachment.pdf': { path: PAGE + ' M6 6.5h2 M6 8.5h4 M6 10.5h4' },
  'attachment.audio': { path: 'M2.5 8h1 M5 5.5v5 M7.5 3.5v9 M10 5.5v5 M12.5 7v2' },
  'attachment.video': { path: 'M2.5 4h8v8h-8z M10.5 7l3-2v6l-3-2' },
  'attachment.archive': { path: 'M2.5 3h11v3h-11z M3.5 6v7h9V6 M6.5 8.5h3' },
  'attachment.other': { path: 'M10.5 5.5 6 10a1.4 1.4 0 0 0 2 2l5-5a3 3 0 0 0-4.2-4.2L4 8.2a4.5 4.5 0 0 0 6.4 6.4' },
  'link.external': { path: 'M6.5 3.5H3.5v9h9v-3 M9 2.5h4.5V7 M13.5 2.5 7.5 8.5' },
  // SPEC-CORES-TIPOS §5.1: issue presets.
  'issue.hotfix': { path: 'M8 14c-2.5 0-4-1.7-4-3.8 0-2.6 2.4-3.6 2.6-6.7 1.6 1 2.4 2.6 2.2 4 .7-.3 1.2-1 1.3-1.8 1.2 1.1 1.9 2.6 1.9 4.4 0 2.2-1.5 3.9-4 3.9z M8 14c-1 0-1.6-.7-1.6-1.6 0-1 .9-1.5 1.1-2.7.9.6 2.1 1.4 2.1 2.7 0 .9-.6 1.6-1.6 1.6z' },
  'issue.test': { path: 'M5.5 2.5h5 M6.5 2.5v4L3.2 12.3a1 1 0 0 0 .9 1.5h7.8a1 1 0 0 0 .9-1.5L9.5 6.5v-4 M4.6 10h6.8' },
  'issue.docs': { path: 'M8 4.2C6.8 3.2 5 2.8 2.5 3v9.5c2.5-.2 4.3.2 5.5 1.2 1.2-1 3-1.4 5.5-1.2V3c-2.5-.2-4.3.2-5.5 1.2z M8 4.2v9.5' },
  // §7.2: folder icons (decoration: the row still reads as a folder).
  'folder.star': { path: 'M8 2.5l1.65 3.4 3.7.5-2.7 2.6.65 3.7L8 10.95 4.7 12.7l.65-3.7-2.7-2.6 3.7-.5z' },
  'folder.archive': { path: 'M2.5 3h11v3h-11z M3.5 6v7h9V6 M6.5 8.5h3', fill: true },
  'folder.inbox': { path: 'M2.5 9.5 4 4h8l1.5 5.5v3h-11z M2.5 9.5h3l1 1.5h3l1-1.5h3' },
  'folder.people': { path: 'M6 7.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4z M2.5 13c0-2 1.6-3.5 3.5-3.5S9.5 11 9.5 13 M10.5 7.5a1.7 1.7 0 1 0 0-3.4 M11 9.6c1.4.3 2.5 1.6 2.5 3.4' },
  'folder.code': { path: 'M5.5 4.5 2.5 8l3 3.5 M10.5 4.5l3 3.5-3 3.5 M9 3 7 13' },
  'folder.media': { path: 'M4.5 3.5h9V11h-9z M2.5 5.5V13h9 M4.5 9.5 7 7l2 2 1.5-1.5 3 3' },
  'folder.journal': { path: 'M4 2.5h8.5v11H4a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1z M5.5 2.5v11 M7.5 5.5h3' },
  // SPEC-ENTERPRISE §8: a restricted folder: a folder with a padlock.
  'folder.lock': { path: 'M2 4.5A1.5 1.5 0 0 1 3.5 3h2.8l1.4 1.5h4.8A1.5 1.5 0 0 1 14 6v1 M8 13H3.5A1.5 1.5 0 0 1 2 11.5v-7 M9.5 10h4.5v4H9.5z M10.5 10V8.8a1.25 1.25 0 0 1 2.5 0V10' },
  // Issue links (SPEC-CORES-TIPOS, LUMI-345): no tone, the link colour.
  'link.commit': { path: 'M1.5 8h4 M10.5 8h4 M8 5.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5z' },
  'link.pr': { path: 'M4.5 5v6 M4.5 3a1.5 1.5 0 1 1 0 .01 M4.5 11.5a1.5 1.5 0 1 1 0 .01 M11.5 11.5a1.5 1.5 0 1 1 0 .01 M11.5 10V6.5a2 2 0 0 0-2-2H7 M8.5 3 7 4.5 8.5 6' },
  'link.repo': { path: 'M3 2.5h7.5a1 1 0 0 1 1 1v9H4a1 1 0 0 1-1-1z M3 11.5a1 1 0 0 1 1-1h7.5 M5.5 2.5v6' },
  'link.note': { path: 'M6.5 9.5l3-3 M7 5l1-1a2.8 2.8 0 0 1 4 4l-1 1 M9 11l-1 1a2.8 2.8 0 0 1-4-4l1-1' },
};
