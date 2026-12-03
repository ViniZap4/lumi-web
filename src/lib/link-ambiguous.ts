// Copy of the ambiguous-wikilink affordance (links contract §1). Its
// own tiny module: the reader and Live import it eagerly, the resolver
// stays lazy.

/** Tooltip of a wikilink whose bare name matches `count` notes. */
export function ambiguousTitle(count: number): string {
  return `Ambíguo: ${count} notas com este nome — converter em link explícito`;
}
