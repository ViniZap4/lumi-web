import { loadBundle } from '#lib/i18n/index.ts';
import type { LayoutLoad } from './$types';

// The catalogs ride on the page data (server render and browser alike); English is one lazy chunk.
export const load: LayoutLoad = async ({ data }) => ({ ...data, t: await loadBundle(data.locale) });
