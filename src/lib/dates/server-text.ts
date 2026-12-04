// The server and the op planners explain failures in pt-BR
// (`message_pt`). In pt-BR that text is shown as is; in another
// locale the caller's localized fallback stands in for it (i18n).

import { locale } from '../i18n/core.svelte.ts';

export function serverText(messagePt: string | null | undefined, fallback: string): string {
  return messagePt && locale() === 'pt-BR' ? messagePt : fallback;
}
