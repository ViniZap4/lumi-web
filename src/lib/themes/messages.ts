// The text of a problem in a theme file (SPEC-THEMES §3.3, §9.1). Values come
// from the file, already cleaned and cut by its reader; shown as text only.
import { fmt, locale } from '../i18n/core.svelte.ts';
import t from '../i18n/catalog/themeFile.ts';
import { clip, type Diag } from './file.ts';
import type { ImportFormat } from './import.ts';

const FORMATS: Record<ImportFormat, string> = { itermcolors: 'iTerm', alacritty: 'Alacritty', base16: 'base16', base24: 'base24', vscode: 'VS Code' };

export function textOfDiag(d: Diag, kind: 'errors' | 'warnings', format?: ImportFormat): string {
  const texts: Record<string, string> = { ...t.import, ...t[kind] };
  let text = texts[d.code] ?? t.errors.unreadable;
  // "Line {line}: the name…" about the whole file: "The name…".
  if (!d.line) text = text.replace(/^\S+ \{line\}: (.)/, (_, c: string) => c.toUpperCase());
  const ratio = d.ratio?.toLocaleString(locale(), { maximumFractionDigits: 2 });
  return fmt(text, { line: d.line ?? '', key: clip(d.key ?? ''), value: d.value ?? '', to: d.to ?? '', ratio: ratio ?? '', format: format ? FORMATS[format] : '' });
}
