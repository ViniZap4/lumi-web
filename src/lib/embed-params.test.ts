import { describe, it, expect } from 'vitest';
import { fileKind, imageDestKind, parseImageAlt, parseSize, parseWikiEmbed, cssLength, dimFromAttr } from '@lumi/lfm/embed-params';
import {
  alignArg, draggedSize, embedAt, embedPatchAt, findEmbeds, planEmbedPatch, planParamChange, sizeArg, snapWidth, type Change,
} from './embed-edit.ts';

const apply = (src: string, c: Change | null) => (c ? src.slice(0, c.from) + c.insert + src.slice(c.to) : src);

describe('parseSize', () => {
  it('reads W and WxH in px and %', () => {
    expect(parseSize('400')).toEqual({ width: { value: 400, unit: 'px' } });
    expect(parseSize('640x360')).toEqual({ width: { value: 640, unit: 'px' }, height: { value: 360, unit: 'px' } });
    expect(parseSize('100%x800')).toEqual({ width: { value: 100, unit: '%' }, height: { value: 800, unit: 'px' } });
  });
  it('clamps and drops zero sides but still counts as a size', () => {
    expect(parseSize('99999999999999999999')).toEqual({ width: { value: 10000, unit: 'px' } });
    expect(parseSize('150%')).toEqual({ width: { value: 100, unit: '%' } });
    expect(parseSize('0')).toEqual({});
    expect(parseSize('0x300')).toEqual({ height: { value: 300, unit: 'px' } });
  });
  it('rejects non-sizes', () => {
    for (const f of ['400x', 'x300', '400px', '40.5', '-400', '400X300', 'abc', '']) expect(parseSize(f), f).toBeNull();
  });
});

describe('parameter run', () => {
  it('takes size and align from the end, in any order', () => {
    expect(parseWikiEmbed('foto.png|400|center')).toMatchObject({ target: 'foto.png', params: { width: { value: 400 }, align: 'center' } });
    expect(parseWikiEmbed('foto.png|center|400')?.params).toEqual({ width: { value: 400, unit: 'px' }, align: 'center' });
  });
  it('keeps the alias before the run, and size-looking text in the middle', () => {
    expect(parseWikiEmbed('foto.png|praia|400')).toMatchObject({ alias: 'praia', params: { width: { value: 400 } } });
    const mid = parseWikiEmbed('foto.png|400|praia')!;
    expect(mid.alias).toBe('400|praia');
    expect(mid.params).toEqual({});
  });
  it('honours escaped pipes', () => {
    expect(parseWikiEmbed('foto.png|a\\|b|400')).toMatchObject({ alias: 'a|b', params: { width: { value: 400 } } });
    expect(parseWikiEmbed('foto.png|a\\|400')).toMatchObject({ alias: 'a|400', params: {} });
  });
  it('splits heading after taking the run', () => {
    expect(parseWikiEmbed('Plano#Riscos|r|50%')).toMatchObject({ target: 'Plano', heading: 'Riscos', alias: 'r', params: { width: { value: 50, unit: '%' } } });
    expect(parseWikiEmbed('|400')).toBeNull();
  });
  it('markdown alt: the written text before the run', () => {
    expect(parseImageAlt('Diagrama|600|right')).toMatchObject({ alt: 'Diagrama', params: { width: { value: 600 }, align: 'right' } });
    expect(parseImageAlt('a|b').alt).toBe('a|b');
    expect(parseImageAlt('a\\|400')).toMatchObject({ alt: 'a\\|400', params: {} });
  });
});

describe('kinds', () => {
  it('by extension', () => {
    expect(fileKind('a.PNG')).toBe('image');
    expect(fileKind('aula.mp4')).toBe('video');
    expect(fileKind('p.flac')).toBe('audio');
    expect(fileKind('m.pdf#page=3')).toBe('pdf');
    expect(fileKind('Plano')).toBeNull();
    expect(imageDestKind('https://x.io/m.pdf?x=1')).toBe('pdf');
    expect(imageDestKind('https://youtu.be/abc')).toBe('youtube');
    expect(imageDestKind('img')).toBe('image');
  });
});

describe('findEmbeds / embedAt', () => {
  const src = 'a ![[x.png|200]] b\n\n```\n![[x.png|200]]\n```\n`![[x.png]]` ![i|300](i.png "t")\n![[x.png|200]]';
  it('lists embeds outside code in order', () => {
    const e = findEmbeds(src);
    expect(e.map((x) => x.raw)).toEqual(['![[x.png|200]]', '![i|300](i.png "t")', '![[x.png|200]]']);
    expect(src.slice(e[1].runFrom, e[1].runTo)).toBe('|300');
  });
  it('finds the embed at or on the cursor line', () => {
    expect(embedAt(src, 0)?.raw).toBe('![[x.png|200]]');
    expect(embedAt(src, src.length)?.from).toBe(src.lastIndexOf('![[x.png|200]]'));
    expect(embedAt('no embeds here', 3)).toBeNull();
  });
});

describe('planning edits (minimal ranged changes of the run only)', () => {
  it('inserts a run where there is none', () => {
    const src = 'x ![[foto.png]] y';
    const c = embedPatchAt(src, 3, { size: '400' })!;
    expect(c).toEqual({ from: 13, to: 13, insert: '|400' });
    expect(apply(src, c)).toBe('x ![[foto.png|400]] y');
  });
  it('changes only the differing characters', () => {
    const src = '![[foto.png|praia|400|center]]';
    const c = embedPatchAt(src, 0, { size: '410' })!;
    expect(c).toEqual({ from: 19, to: 20, insert: '1' });
    expect(apply(src, embedPatchAt(src, 0, { align: 'right' }))).toBe('![[foto.png|praia|400|right]]');
  });
  it('writes the canonical order and keeps the other field as written', () => {
    expect(apply('![[a.png|center|0x300]]', embedPatchAt('![[a.png|center|0x300]]', 0, { align: 'left' }))).toBe('![[a.png|0x300|left]]');
  });
  it('removes the whole run with its separators, never the alias', () => {
    const src = '![[foto.png|praia|400|center]]';
    expect(apply(src, embedPatchAt(src, 0, { size: null, align: null }))).toBe('![[foto.png|praia]]');
    const md = '![Diagrama|600|right](https://exemplo.com/d.png)';
    expect(apply(md, embedPatchAt(md, 0, { size: null }))).toBe('![Diagrama|right](https://exemplo.com/d.png)');
  });
  it('markdown images and empty alts', () => {
    const md = '![](a.png)';
    expect(apply(md, embedPatchAt(md, 0, { size: '560', align: 'center' }))).toBe('![|560|center](a.png)');
  });
  it('no-op and invalid patches plan nothing', () => {
    const src = '![[a.png|400]]';
    expect(embedPatchAt(src, 0, { size: '400' })).toBeNull();
    expect(planParamChange(src, findEmbeds(src)[0], { size: 'big' })).toBeNull();
  });
  it('by source + occurrence (reader)', () => {
    const src = '![[a.png]]\n\n![[a.png]]\n';
    expect(apply(src, planEmbedPatch(src, '![[a.png]]', 1, { align: 'right' }))).toBe('![[a.png]]\n\n![[a.png|right]]\n');
    expect(planEmbedPatch(src, '![[a.png]]', 2, { align: 'right' })).toBeNull();
  });
});

describe('ex arguments, drag and validation', () => {
  it('sizeArg / alignArg', () => {
    expect(sizeArg('400')).toBe('400');
    expect(sizeArg('M')).toBe('400');
    expect(sizeArg('full')).toBe('100%');
    expect(sizeArg('orig')).toBeNull();
    expect(sizeArg('huge')).toBeUndefined();
    expect(alignArg('CENTER')).toBe('center');
    expect(alignArg('none')).toBeNull();
    expect(alignArg('middle')).toBeUndefined();
  });
  it('snaps to 10 px and keeps px aspect', () => {
    expect(snapWidth(404)).toBe(400);
    expect(snapWidth(5)).toBe(40);
    expect(snapWidth(900, 700)).toBe(700);
    expect(draggedSize(320, { width: { value: 640, unit: 'px' }, height: { value: 360, unit: 'px' } })).toBe('320x180');
    expect(draggedSize(320, { width: { value: 50, unit: '%' }, height: { value: 10, unit: '%' } })).toBe('320');
  });
  it('cssLength accepts only validated numbers', () => {
    expect(cssLength('400px')).toBe('400px');
    expect(cssLength('50%')).toBe('50%');
    for (const bad of ['400', '1px;background:red', '0px', '101%', '99999px', 'calc(1px)', null]) expect(cssLength(bad), String(bad)).toBeNull();
    expect(dimFromAttr('50%')).toEqual({ value: 50, unit: '%' });
  });
});
