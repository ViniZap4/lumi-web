// What the bottom line says (SPEC-ADMIN §6): at most four keys, by where the cursor is; `?` has the rest. It says
// nothing about the frame around the page (menus, page jumps), so it holds whatever that frame looks like.

export const LEGEND_MAX = 4;

export interface LegendItem {
	readonly keys: string;
	readonly label: string;
}

/** A letter that works now, with what its control says; `row`: it acts on the row under the cursor. */
export interface Letter {
	readonly key: string;
	readonly label: string;
	readonly row: boolean;
}

export interface Spot {
	/** Where the keyboard is: on the page, in the menu, in a field, on one of several choices. */
	readonly zone: 'page' | 'rail' | 'search' | 'field' | 'choice';
	readonly rows: boolean;
	/** What Enter does to the row under the cursor. */
	readonly enter: 'open' | 'close' | null;
	readonly letters: readonly Letter[];
	/** Esc goes up to the list. */
	readonly detail: boolean;
	/** `/` has something to look through. */
	readonly search: boolean;
}

export type LegendWords = Readonly<Record<'move' | 'open' | 'close' | 'search' | 'back' | 'choose' | 'next' | 'toPage' | 'leave', string>>;

export function legendKeys(s: Spot, w: LegendWords, locale: string): LegendItem[] {
	const it = (keys: string, label: string): LegendItem => ({ keys, label });
	if (s.zone === 'rail') return [it('j k', w.move), it('Enter', w.open), it('l', w.toPage)];
	if (s.zone === 'search') return [it('Enter', w.search), it('Esc', w.leave)];
	if (s.zone === 'field') return [it('Esc', w.leave)];
	if (s.zone === 'choice') return [it('j k', w.choose), it('Enter', w.next), it('Esc', w.close)];
	const letter = (l: Letter) => it(l.key, l.label.toLocaleLowerCase(locale));
	const page = s.letters.filter((l) => !l.row);
	return [
		...(s.rows ? [it('j k', w.move)] : []),
		...(s.enter ? [it('Enter', w[s.enter])] : []),
		...s.letters.filter((l) => l.row).map(letter),
		// Letting a blocked person back in is why the page was opened.
		...page.filter((l) => l.key === 'u').map(letter),
		...page.filter((l) => l.key === 'a').map(letter),
		...(s.detail && s.enter !== 'close' ? [it('Esc', w.back)] : []),
		...(s.search ? [it('/', w.search)] : []),
		...page.filter((l) => l.key !== 'a' && l.key !== 'u').map(letter)
	].slice(0, LEGEND_MAX);
}
