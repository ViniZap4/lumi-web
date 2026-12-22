import { themeCss } from '#lib/server/theme.ts';
import type { RequestHandler } from './$types';

/** The colours of one theme, so the picker can put them on the page without a reload. */
export const GET: RequestHandler = ({ params }) => new Response(themeCss(params.id), { headers: { 'Content-Type': 'text/css; charset=utf-8' } });
