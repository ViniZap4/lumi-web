import type { Catalog } from '../core.svelte.ts';
import type { messages } from './publish.ts';

export default {
  whatAll: 'ALL notes in this book, including the ones you create later,',
  whatFolder: 'every note in the folder “{folder}”, including the ones you create later,',
  whatFlagged: 'the notes you mark with “Publish”',
  consent: 'The mirror server will be able to show {what} to anyone on the internet, without signing in and without identifying who reads (anonymous reading). Published content stops being private: anyone can copy it, and revoking later does not delete copies others already made. ',
  index: 'Search engines (Google etc.) may index the pages.',
  noIndex: 'The pages ask search engines not to index them.',
} satisfies Catalog<typeof messages>;
