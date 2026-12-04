import type { Catalog } from '../core.svelte.ts';
import type { messages } from './booksShell.ts';

export default {
  banner: {
    dedupe: 'This book is also on {others}. It syncs through {bound}.',
    added: { one: '{n} book added from {server}', other: '{n} books added from {server}' },
  },
} satisfies Catalog<typeof messages>;
