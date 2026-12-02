// A line prefix some suggestion provider could claim (SPEC-PARTE2 §13):
// `[[target#` / `[[…|`, `![[`, `#tag`, `> [!`, an opening fence. Cheap:
// tested on every query before the providers chunk is even loaded.
export const SUGGEST_HINT =
  /\[\[[^\]\n]*[#|][^\]\n]*$|!\[\[[^\]\n]*$|(?:^|[\s(])#[\p{L}\p{N}_][\p{L}\p{N}_/-]*$|^\s*(?:>\s*)+\[![\w-]*$|^\s{0,3}(?:`{3,}|~{3,})[\w+#.-]*$/u;

// Suggestions v2: `/snippet`, an inline opener on the line, a word of
// three or more characters at the caret.
const SNIPPET_HINT = /(?:^|\s)\/(?:\p{L}[\p{L}\p{M}\p{N}]*)?$/u;
const CLOSER_HINT = /[*_=~`$[]/;
const WORD_HINT = /[\p{L}\p{M}\p{N}_-]{3,}$/u;
const OPEN_WIKI = /\[\[[^\]\n]*$/;

export interface HintFlags {
  snippets: boolean;
  closers: boolean;
  words: boolean;
}

export function suggestHint(before: string, flags: HintFlags | null | undefined): boolean {
  if (SUGGEST_HINT.test(before)) return true;
  // An open `[[` is the note picker's (link-helper.ts); v2 stays out.
  if (!flags || OPEN_WIKI.test(before)) return false;
  return (flags.snippets && SNIPPET_HINT.test(before)) || (flags.closers && CLOSER_HINT.test(before)) || (flags.words && WORD_HINT.test(before));
}
