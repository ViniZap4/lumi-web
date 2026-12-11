// The compact embed's excerpt (SPEC-QUADRO-VIVO §11, LUMI-291): a note
// embed in the floating panel is one linked line and a two-line plain
// excerpt of the target's first prose, never its `# Title` as a heading.
// Pure; no DOM.

/** The fragment without its leading `# Title` line (the line names it). */
export function withoutTitle(md: string): string {
  return md.replace(/^\s*#\s[^\n]*\n*/, '');
}

/** The first prose of `md` as plain text: headings, fences, embeds,
 *  comment callouts, tables and rules are skipped; list / quote / task
 *  markers and inline syntax are dropped. At most `max` characters. */
export function embedExcerpt(md: string, max = 240): string {
  const out: string[] = [];
  let fence = false;
  let len = 0;
  for (const raw of md.replace(/^---\n[\s\S]*?\n---\n/, '').split('\n')) {
    const l = raw.trim();
    if (/^(```|~~~)/.test(l)) {
      fence = !fence;
      continue;
    }
    if (fence) continue;
    if (!l) {
      if (len >= 80) break;
      continue;
    }
    if (/^#{1,6}\s/.test(l) || /^!\[\[/.test(l) || /^\|/.test(l) || /^([-*_])\1{2,}$/.test(l) || /^>\s*\[!comment\]/i.test(l)) continue;
    const t = l
      .replace(/^>\s?(\[![^\]]*\][+-]?\s*)?/, '')
      .replace(/^([-*+]|\d+[.)])\s+(\[.\]\s+)?/, '')
      .replace(/!\[\[[^\]]*\]\]/g, '')
      .replace(/\[\[([^\]|#^]+)(?:[#^][^\]|]*)?(?:\|([^\]]*))?\]\]/g, (_m, a: string, b?: string) => b ?? a)
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/(\*\*|__|==|~~|\*|_|`)/g, '')
      .replace(/\s+[📅⏳🛫✅❌🔁➕][^📅⏳🛫✅❌🔁➕]*$/u, '')
      .replace(/\s+\^[A-Za-z0-9-]+$/, '')
      .trim();
    if (!t) continue;
    out.push(t);
    len += t.length;
    if (len >= max) break;
  }
  const s = out.join(' ');
  return s.length > max ? s.slice(0, max - 1).trimEnd() + '…' : s;
}
