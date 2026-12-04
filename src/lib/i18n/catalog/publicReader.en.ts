import type { Catalog } from '../core.svelte.ts';
import type { messages } from './publicReader.ts';

export default {
  badge: 'Public reading · read-only',
  loading: 'Loading…',
  notesLabel: 'Published notes',
  empty: 'No published notes.',
  pick: 'Pick a note.',
  loadFailed: 'Could not load.',
  error: {
    notFound: 'Book or note not found.',
    gone: 'This book is no longer public.',
    rateLimitedRetry: 'Too many reads in a row. Try again in {s} s.',
    rateLimited: 'Too many reads in a row. Wait a moment.',
    network: 'Could not reach the server.',
    status: 'The server answered {status}.',
  },
} satisfies Catalog<typeof messages>;
