import type { Plural } from './format.ts';

/** The shape the English catalog must match: same keys, strings for strings, plural objects for plurals. */
export type Catalog<T> = T extends string
	? string
	: T extends { other: string }
		? Plural
		: { [K in keyof T]: Catalog<T[K]> };
