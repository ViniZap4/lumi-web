import type { Catalog } from '../core.svelte.ts';
import type { messages } from './links.ts';

export default {
  copied: 'Link copied',
  clipboardUnavailable: 'Clipboard unavailable',
  copy: {
    unnamed: 'This note has no name for the link yet',
    noHeading: 'No heading at or above the cursor',
    noBlock: 'No block at the cursor',
    readOnly: 'This book is read-only: can\'t create the block\'s ^id.',
  },
  embed: {
    open: 'open',
    missing: 'not found: {target}',
  },
  ambiguousTitle: 'Ambiguous: {n} notes with this name — convert to an explicit link',
} satisfies Catalog<typeof messages>;
