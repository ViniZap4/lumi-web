// Hint mode (Vimium-style, as the lumi web client): label what can be clicked with a short home-row code; typing the
// code clicks it (`f`) or focuses it (`F`). Pure label maths plus a DOM collector.

const ALPHABET = 'asdfghjklqwertyuiopzxcvbnm';

/** `n` prefix-free labels, shortest first: single letters while they suffice, else all labels share one length. */
export function hintLabels(n: number, alphabet = ALPHABET): string[] {
	if (n <= 0) return [];
	const k = alphabet.length;
	let len = 1;
	while (k ** len < n) len++;
	const out: string[] = [];
	for (let i = 0; i < n; i++) {
		let s = '';
		let v = i;
		for (let j = 0; j < len; j++) {
			s = alphabet[v % k] + s;
			v = Math.floor(v / k);
		}
		out.push(s);
	}
	return out;
}

/** Labels still matching the typed prefix; `hit` when exactly one label equals it. */
export function filterHints(labels: readonly string[], typed: string): { live: number[]; hit: number | null } {
	const live: number[] = [];
	let hit: number | null = null;
	labels.forEach((l, i) => {
		if (l.startsWith(typed)) live.push(i);
		if (l === typed) hit = i;
	});
	return { live, hit };
}

export const HINT_SELECTOR =
	'#conteudo a[href], #conteudo button:not(:disabled), #conteudo input:not(:disabled):not([type="hidden"]), #conteudo select:not(:disabled), #conteudo summary, [data-frame] :is(a[href], button, summary, select), .toolbar a[href], [role="tab"]';

/** Visible, on-screen things to label. The rail or the phone's bars, whichever is hidden, are skipped by their own visibility. */
export function collectHintTargets(root: ParentNode = document, viewport = { w: window.innerWidth, h: window.innerHeight }): HTMLElement[] {
	const out: HTMLElement[] = [];
	const seen = new Set<HTMLElement>();
	for (const el of Array.from(root.querySelectorAll<HTMLElement>(HINT_SELECTOR))) {
		if (seen.has(el) || el.closest('[data-hint-skip], [aria-hidden="true"], [inert]')) continue;
		// What a closed menu holds may still have a size.
		const shut = el.closest('details:not([open])');
		if (shut && el.parentElement !== shut) continue;
		const r = el.getBoundingClientRect();
		if (r.width < 2 || r.height < 2) continue;
		if (r.bottom < 0 || r.right < 0 || r.top > viewport.h || r.left > viewport.w) continue;
		const cs = getComputedStyle(el);
		if (cs.visibility === 'hidden' || cs.display === 'none') continue;
		seen.add(el);
		out.push(el);
	}
	return out;
}
