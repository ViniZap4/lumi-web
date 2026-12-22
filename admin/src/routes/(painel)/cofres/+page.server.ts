import type { PageServerLoad } from './$types';

/** The list itself is the layout's: it stays beside the book it opens. */
export const load: PageServerLoad = ({ url }) => {
	const deleted = url.searchParams.get('apagado');
	return { deleted: deleted && deleted.length <= 128 ? deleted : null };
};
