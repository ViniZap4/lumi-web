import type { Catalog } from '../core.svelte.ts';
import type { messages } from './linksShell.ts';

export default {
  usage: 'usage: :links convert [book]',
} satisfies Catalog<typeof messages>;
