import type { Catalog } from '../core.svelte.ts';
import type { messages } from './aiShell.ts';

export default {
  banner: 'AI is on in this book, set by {who} ({mode}).',
  someAdmin: 'an admin',
  read: 'read',
  readWrite: 'read and write',
} satisfies Catalog<typeof messages>;
