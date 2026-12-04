import type { Catalog } from '../core.svelte.ts';
import type { messages } from './templatesShell.ts';

export default {
  readOnlyNew: 'Read-only: this book doesn\'t take new notes.',
  openToInsert: 'Open the note in the editor to insert a template.',
  nameRequired: 'Type a name for the note.',
} satisfies Catalog<typeof messages>;
