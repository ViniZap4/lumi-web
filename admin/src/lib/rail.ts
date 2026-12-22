/** The two states of the menu at the side. Without a choice (`auto`) the width decides: open from 1280 px (theme.css). */
export type RailState = 'open' | 'compact';

export const RAIL_COOKIE = 'lumi_admin_rail';

/** Only known values reach the page: the cookie is attacker-settable on a shared host, the HTML is not. */
export function railOf(raw: string | null | undefined): RailState | 'auto' {
	return raw === 'open' || raw === 'compact' ? raw : 'auto';
}
