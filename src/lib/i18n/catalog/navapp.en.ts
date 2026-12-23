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
  body: {
    readOnly: 'This book is read-only.',
    connecting: 'Connecting… the text opens for editing in a moment.',
  },
  windowBlocked: 'The browser blocked the new tab',
} satisfies Catalog<typeof messages>;
