import type { Catalog } from '../core.svelte.ts';
import type { messages } from './presence.ts';

export default {
  people: 'Who is here',
  here: '{name} is here',
  you: 'You, somewhere else',
  someone: 'Someone',
  moved: {
    after: '{key}: somebody else moved it to {to} after you',
    before: '{key}: somebody else had moved it to {to}; your move stands',
    both: 'Two people moved this card at the same time: there is more than one now ({to}). Delete the extra one',
    gone: 'Somebody else deleted this card while you were moving it',
  },
  edited: {
    over: 'Somebody else changed the same part of this card; your text stands',
    gone: 'Somebody else deleted this card; your text is in a new one',
  },
} satisfies Catalog<typeof messages>;
