// Copy shared by the links dialog and the converter (tiny, eager-safe).

import tl from '../../lib/i18n/catalog/linksUi.ts';

export type SkipReason = 'missing' | 'ambiguous' | 'unsupported';

/** Why a link stays as it is (read at call time: follows the language). */
export function skipReason(r: SkipReason): string {
  return tl.skip[r];
}
