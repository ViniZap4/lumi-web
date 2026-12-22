import type { Catalog } from '../core.svelte.ts';
import type { messages } from './fixedServer.ts';

export default {
  otherServer: 'This lumi only works with its own server. The link points to another server.',
  unreachable: 'The server did not answer.',
  retry: 'Try again',
  held: {
    one: '{n} account of another server is kept on this device. This lumi does not use it; its offline copies and unsent edits stay here.',
    other: '{n} accounts of other servers are kept on this device. This lumi does not use them; their offline copies and unsent edits stay here.',
  },
} satisfies Catalog<typeof messages>;
