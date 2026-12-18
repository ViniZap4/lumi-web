// The WHATWG URL global, present in every browser, Node, Deno and Bun.
// Declared here (instead of lib "dom" or @types/node) so the package
// type-checks with no DOM and no runtime-specific types.
declare class URL {
  constructor(input: string, base?: string);
  readonly host: string;
  readonly pathname: string;
  readonly searchParams: { get(name: string): string | null };
}
