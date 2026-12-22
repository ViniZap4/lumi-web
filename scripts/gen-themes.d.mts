export interface Source { catalog: string; credits: string; licenses: string }
export function build(src: Source): Record<string, string>;
export function read(spec: string): Source;
