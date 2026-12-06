/** A message split around its `{slot}` placeholders, so markup (a link, a <code>) can be put in them. */
export type Part = { readonly text: string } | { readonly slot: string };

export function parts(template: string): Part[] {
	return template
		.split(/(\{\w+\})/)
		.filter((s) => s !== '')
		.map((s) => (/^\{\w+\}$/.test(s) ? { slot: s.slice(1, -1) } : { text: s }));
}
