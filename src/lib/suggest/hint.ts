// A line prefix some suggestion provider could claim (SPEC-PARTE2 §13):
// `[[target#` / `[[…|`, `![[`, `#tag`, `> [!`, an opening fence. Cheap:
// tested on every query before the providers chunk is even loaded.
export const SUGGEST_HINT =
  /\[\[[^\]\n]*[#|][^\]\n]*$|!\[\[[^\]\n]*$|(?:^|[\s(])#[\p{L}\p{N}_][\p{L}\p{N}_/-]*$|^\s*(?:>\s*)+\[![\w-]*$|^\s{0,3}(?:`{3,}|~{3,})[\w+#.-]*$/u;
