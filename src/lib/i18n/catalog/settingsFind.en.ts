import type { Catalog } from '../core.svelte.ts';
import type { messages } from './settingsFind.ts';
import { SERVER_LOCKED } from '../../fixed-server.ts';

export default {
  sections: 'Sections',
  books: 'In each book',
  ai: 'Agent tokens and consents',
  accounts: 'Accounts, sessions and two-step verification',
  account: SERVER_LOCKED ? 'Account of {name}' : 'Account of {name} at {server}',
  expired: SERVER_LOCKED ? 'Sign in again to the account of {name}' : 'Sign in again to the account of {name} at {server}',
  book: SERVER_LOCKED ? 'Settings of the book of @{user}' : 'Settings of the book of @{user} at {server}',
  tab: SERVER_LOCKED ? 'Tab of the book {book}, of @{user}' : 'Tab of the book {book}, of @{user} at {server}',
  more: {
    one: '{n} more result. Add a word to reach it.',
    other: '{n} more results. Add a word to reach them.',
  },
} satisfies Catalog<typeof messages>;
