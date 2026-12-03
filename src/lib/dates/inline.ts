// Inline prose of an agenda / calendar title (tokens already stripped by
// agenda.read): HTML-escaped, with **bold**, *em*, `code`, ~~strike~~,
// ==mark== and links shown as their text. Never raw HTML.

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeHTML(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ESC[c]);
}

export function inlineTitle(s: string): string {
  let t = escapeHTML(s);
  t = t.replace(/!?\[\[([^\]|]+?)(?:\|([^\]]+))?\]\]/g, (_m, target: string, alias?: string) => `<span class="dl">${alias ?? target.replace(/#.*$/, '').split('/').pop()}</span>`);
  t = t.replace(/\[([^\]]+)\]\([^)]*\)/g, '<span class="dl">$1</span>');
  t = t.replace(/`([^`]+)`/g, '<code>$1</code>');
  t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  t = t.replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
  t = t.replace(/~~([^~]+)~~/g, '<s>$1</s>');
  t = t.replace(/==([^=]+)==/g, '<mark>$1</mark>');
  return t;
}
