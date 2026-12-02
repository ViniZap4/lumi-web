// @vitest-environment jsdom
//
// Embed size / alignment and media kinds in the renderer (LFM 1.1
// §3.14): what survives DOMPurify, and the embed editing UI.

import { describe, it, expect, vi } from 'vitest';
import { renderMarkdown } from './markdown.ts';
import { enhanceEmbeds, embedOccurrence } from './embed-tools.ts';
import { planEmbedPatch } from './embed-edit.ts';

function dom(md: string): HTMLElement {
  const host = document.createElement('div');
  host.innerHTML = renderMarkdown(md);
  return host;
}

describe('renderer: block embeds', () => {
  it('sized, aligned image: class + custom property set from validated numbers', () => {
    const el = dom('![[foto.png|400|center]]').querySelector<HTMLElement>('.md-embed')!;
    expect(el.classList.contains('md-embed-image')).toBe(true);
    expect(el.classList.contains('md-align-center')).toBe(true);
    expect(el.getAttribute('data-w')).toBe('400px');
    expect(el.getAttribute('style')).toBe('--md-embed-w:400px');
    // Book files load through the files API: the source is parked (attachments/hydrate.ts).
    expect(el.querySelector('img')?.getAttribute('data-lumi-src')).toBe('foto.png');
    expect(el.querySelector('img')?.hasAttribute('src')).toBe(false);
    expect(el.getAttribute('data-er')).toBe('![[foto.png|400|center]]');
  });
  it('percent width, px height', () => {
    const el = dom('![[manual.pdf|100%x800]]').querySelector<HTMLElement>('.md-embed')!;
    expect(el.getAttribute('style')).toBe('--md-embed-w:100%;--md-embed-h:800px');
    expect(el.querySelector('a.md-embed-file')?.getAttribute('data-lumi-src')).toBe('manual.pdf');
    expect(el.querySelector('a.md-embed-file')?.hasAttribute('href')).toBe(false);
    expect(el.querySelector('a.md-embed-file')?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(el.querySelector('iframe, object, embed')).toBeNull();
  });
  it('local video and audio get controls; audio has no height', () => {
    const v = dom('![[aula.mp4|640x360|left]]').querySelector('video')!;
    expect(v.getAttribute('data-lumi-src')).toBe('aula.mp4');
    expect(v.hasAttribute('src')).toBe(false);
    expect(v.hasAttribute('controls')).toBe(true);
    expect(v.getAttribute('preload')).toBe('metadata');
    const a = dom('![[p.mp3|300x50]]').querySelector<HTMLElement>('.md-embed')!;
    expect(a.querySelector('audio')).not.toBeNull();
    expect(a.hasAttribute('data-h')).toBe(false);
  });
  it('remote media never loads by itself: a link card', () => {
    const el = dom('![aula|600](https://exemplo.com/a.mp4)');
    expect(el.querySelector('video')).toBeNull();
    const a = el.querySelector('a.md-embed-link')!;
    expect(a.getAttribute('href')).toBe('https://exemplo.com/a.mp4');
    expect(a.getAttribute('target')).toBe('_blank');
  });
  it('YouTube keeps the allow-listed sandboxed iframe inside a sized wrapper', () => {
    const el = dom('![|560|center](https://youtu.be/abc123)').querySelector<HTMLElement>('.md-embed-youtube')!;
    expect(el.getAttribute('style')).toBe('--md-embed-w:560px');
    const f = el.querySelector('iframe')!;
    expect(f.getAttribute('src')).toBe('https://www.youtube-nocookie.com/embed/abc123');
    expect(f.getAttribute('sandbox')).toContain('allow-scripts');
  });
  it('video players get an origin-only Referer (YouTube Error 153, #17); nothing else does', () => {
    const yt = dom('![](https://youtu.be/abc123)').querySelector('iframe')!;
    expect(yt.getAttribute('referrerpolicy')).toBe('strict-origin-when-cross-origin');
    const vimeo = dom('![](https://vimeo.com/42)').querySelector('iframe')!;
    expect(vimeo.getAttribute('referrerpolicy')).toBe('strict-origin-when-cross-origin');
    // Raw HTML cannot opt out of (or widen) the policy.
    const raw = dom('<iframe src="https://www.youtube.com/embed/x" referrerpolicy="unsafe-url"></iframe>').querySelector('iframe')!;
    expect(raw.getAttribute('referrerpolicy')).toBe('strict-origin-when-cross-origin');
    // Off the allow-list (or plain http) the iframe is gone.
    expect(dom('<iframe src="http://www.youtube.com/embed/x"></iframe>').querySelector('iframe')).toBeNull();
    expect(dom('<iframe src="https://evil.example/x"></iframe>').querySelector('iframe')).toBeNull();
    // Remote images keep no-referrer (click-to-load placeholder).
    expect(dom('![x](https://img.test/a.png)').innerHTML).not.toContain('strict-origin');
  });
  it('note transclusion card takes width and alignment', () => {
    const el = dom('![[Plano#Riscos|50%|right]]').querySelector<HTMLElement>('.md-embed-note')!;
    expect(el.textContent).toContain('Plano › Riscos');
    expect(el.classList.contains('md-align-right')).toBe(true);
  });
  it('a YouTube line inside a fence stays code (lifting runs on tokens now)', () => {
    const out = renderMarkdown('```\n![](https://youtu.be/abc)\n```');
    expect(out).not.toContain('<iframe');
  });
});

describe('sanitiser: sizes cannot inject style', () => {
  it('raw HTML data-w / data-h are validated; style is always dropped', () => {
    const host = dom('<div data-w="1px;background:url(//evil)" data-h="50%" style="color:red">x</div>');
    const d = host.querySelector('div[data-h]') as HTMLElement;
    expect(d.hasAttribute('data-w')).toBe(false);
    expect(d.getAttribute('style')).toBe('--md-embed-h:50%');
    expect(host.innerHTML).not.toContain('evil');
    expect(host.innerHTML).not.toContain('color:red');
  });
  it('a crafted alt cannot leave the attribute', () => {
    const host = dom('![x" onerror="alert(1)|400](a.png)');
    expect(host.querySelector('[onerror]')).toBeNull();
    expect(host.querySelector('img')?.getAttribute('alt')).toBe('x" onerror="alert(1)');
  });
  it('inline images keep their size, never an alignment', () => {
    const img = dom('texto ![a|200x100|center](a.png) fim').querySelector('img')!;
    expect(img.getAttribute('style')).toBe('--md-embed-w:200px;--md-embed-h:100px');
    expect(img.closest('.md-embed')).toBeNull();
  });
});

describe('embed editing UI', () => {
  it('toolbar buttons commit one patch for the right occurrence', () => {
    const src = '![[a.png]]\n\n![[a.png|400]]\n\n![[a.png]]';
    const root = dom(src);
    const onedit = vi.fn();
    enhanceEmbeds(root, onedit);
    const embeds = root.querySelectorAll<HTMLElement>('.md-embed');
    expect(embeds).toHaveLength(3);
    expect(embedOccurrence(root, embeds[2])).toBe(1);
    embeds[2].querySelector<HTMLButtonElement>('button[data-align="right"]')!.click();
    expect(onedit).toHaveBeenCalledWith('![[a.png]]', 1, { align: 'right' });
    const ch = planEmbedPatch(src, '![[a.png]]', 1, { align: 'right' })!;
    expect(src.slice(0, ch.from) + ch.insert + src.slice(ch.to)).toBe('![[a.png]]\n\n![[a.png|400]]\n\n![[a.png|right]]');
    embeds[1].querySelector<HTMLButtonElement>('button[data-size="orig"]')!.click();
    expect(onedit).toHaveBeenLastCalledWith('![[a.png|400]]', 0, { size: null });
  });
  it('the active alignment toggles back to the default', () => {
    const root = dom('![[a.png|center]]');
    const onedit = vi.fn();
    enhanceEmbeds(root, onedit);
    root.querySelector<HTMLButtonElement>('button[data-align="center"]')!.click();
    expect(onedit).toHaveBeenCalledWith('![[a.png|center]]', 0, { align: null });
  });
  it('dragging the handle commits one snapped width', () => {
    const root = dom('![[a.png|300|left]]');
    document.body.append(root);
    const onedit = vi.fn();
    enhanceEmbeds(root, onedit);
    const el = root.querySelector<HTMLElement>('.md-embed')!;
    el.getBoundingClientRect = () => ({ width: 300 }) as DOMRect;
    const handle = el.querySelector<HTMLElement>('.md-embed-handle')!;
    const ev = (type: string, x: number) => {
      const e = new MouseEvent(type, { clientX: x, button: 0, bubbles: true }) as MouseEvent & { pointerId: number };
      Object.defineProperty(e, 'pointerId', { value: 1 });
      handle.dispatchEvent(e);
    };
    ev('pointerdown', 100);
    ev('pointermove', 150);
    ev('pointermove', 203);
    expect(el.querySelector('.md-embed-width')?.textContent).toBe('400 px');
    expect(onedit).not.toHaveBeenCalled();
    ev('pointerup', 203);
    expect(onedit).toHaveBeenCalledTimes(1);
    expect(onedit).toHaveBeenCalledWith('![[a.png|300|left]]', 0, { size: '400' });
    root.remove();
  });
  it('Escape cancels a drag without committing', () => {
    const root = dom('![[a.png|300]]');
    document.body.append(root);
    const onedit = vi.fn();
    enhanceEmbeds(root, onedit);
    const el = root.querySelector<HTMLElement>('.md-embed')!;
    const handle = el.querySelector<HTMLElement>('.md-embed-handle')!;
    handle.dispatchEvent(new MouseEvent('pointerdown', { clientX: 0, button: 0, bubbles: true }));
    handle.dispatchEvent(new MouseEvent('pointermove', { clientX: 90, bubbles: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    handle.dispatchEvent(new MouseEvent('pointerup', { clientX: 90, bubbles: true }));
    expect(onedit).not.toHaveBeenCalled();
    expect(el.style.width).toBe('');
    root.remove();
  });
});
