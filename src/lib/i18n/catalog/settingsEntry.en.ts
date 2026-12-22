import type { Catalog } from '../core.svelte.ts';
import type { messages } from './settingsEntry.ts';
import { SERVER_LOCKED } from '../../fixed-server.ts';

export default {
  account: SERVER_LOCKED ? '{name}.' : '{name} on {server}.',
  accountNow: SERVER_LOCKED ? '{name}, the current account.' : '{name} on {server}, the current account.',
  bookOf: SERVER_LOCKED ? 'A book of @{user}.' : 'A book of @{user} on {server}.',
  signIn: 'Sign in again',
  signInDesc: 'The session expired. Nothing on this device was lost.',
  signInBook: 'The session of this account expired. Sign in to see the settings of this book.',
  openBook: 'Open the settings of this book',
  openBookDesc: 'The book opens underneath. Esc goes back to where you were.',
  switchTo: 'Switch to this account',
  switchDesc: 'Opens its last book.',
  signOut: 'Sign out…',
  signOutDesc: 'In the list of accounts, x signs out. Only in this browser.',
  books: 'Books of this account',
  noBooks: 'No book of this account on this device.',
} satisfies Catalog<typeof messages>;
