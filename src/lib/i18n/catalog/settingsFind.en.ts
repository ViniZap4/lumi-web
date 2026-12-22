import type { Catalog } from '../core.svelte.ts';
import type { messages } from './settingsFind.ts';

export default {
  sections: 'Sections',
  books: 'In each book',
  ai: 'Agent tokens and consents',
  accounts: 'Accounts, sessions and two-step verification',
  account: 'Account of {name} at {server}',
  expired: 'Sign in again to the account of {name} at {server}',
  book: 'Settings of the book of @{user} at {server}',
  tab: 'Tab of the book {book}, of @{user} at {server}',
  more: {
    one: '{n} more result. Add a word to reach it.',
    other: '{n} more results. Add a word to reach them.',
  },
} satisfies Catalog<typeof messages>;
