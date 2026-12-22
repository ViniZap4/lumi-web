import { SERVER_LOCKED } from '../../fixed-server.ts';
import type { Catalog } from '../core.svelte.ts';
import type { messages } from './booksShell.ts';

export default {
  banner: {
    dedupe: SERVER_LOCKED ? 'This book is in more than one account on this device. It syncs through {bound}.' : 'This book is also on {others}. It syncs through {bound}.',
    added: SERVER_LOCKED ? { one: '{n} book added', other: '{n} books added' } : { one: '{n} book added from {server}', other: '{n} books added from {server}' },
  },
} satisfies Catalog<typeof messages>;
