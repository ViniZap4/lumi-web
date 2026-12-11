import type { Catalog } from '../core.svelte.ts';
import type { messages } from './navapp.ts';

export default {
  title: {
    home: 'Home',
    books: 'Books',
    settings: 'Settings',
    book: 'Book',
  },
  hints: 'hints',
  hintsLegend: 'hints · Esc cancels',
  body: {
    label: 'Note text',
    edit: 'Edit the text',
    readOnly: 'This book is read-only.',
    connecting: 'Connecting… the text opens for editing in a moment.',
    hint: '⌘⏎ saves · Esc cancels',
    save: 'Save',
    cancel: 'Cancel',
    empty: 'No text. Click or press i to write.',
  },
  windowNew: 'New window (new tab)',
  windowBlocked: 'The browser blocked the new tab',
} satisfies Catalog<typeof messages>;
