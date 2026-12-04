// Copy of the ambiguous-wikilink affordance (links contract §1). Its
// own tiny module: the reader and Live import it eagerly, the resolver
// stays lazy.

import { fmt } from './i18n/core.svelte.ts';
import tl from './i18n/catalog/links.ts';

/** Tooltip of a wikilink whose bare name matches `count` notes. */
export function ambiguousTitle(count: number): string {
  return fmt(tl.ambiguousTitle, { n: count });
}
