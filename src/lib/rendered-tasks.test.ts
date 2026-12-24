// @vitest-environment jsdom
// A click changes the line its task was drawn from, whatever else in the
// note looks like a task, and nothing at all when that line is not there
// any more.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount, unmount } from 'svelte';
import MarkdownView from '../components/MarkdownView.svelte';
import { refreshDateChips } from './date-chips.ts';
import { hideTitleH1 } from './panel-body.ts';
import { DEFAULT_TASK_STATUSES } from '@lumi/lfm/status';
import { createDocRenderCache, drawnTasks, renderBlocks, setRenderTaskStatuses, taskAtPlace, type TaskPlace } from './markdown.ts';
import { enhanceRendered, taskPlaceOf } from './rendered-enhance.ts';
import { applyChanges, followTask, taskStatusChanges } from './task-status-edit.ts';

const open: Record<string, unknown>[] = [];
afterEach(() => {
  for (const c of open.splice(0)) void unmount(c);
  document.body.replaceChildren();
});

/** The page of `md`, and what a click on the task of `text` says. */
async function page(md: string) {
  const root = document.body.appendChild(document.createElement('div'));
  const asked: TaskPlace[] = [];
  open.push(mount(MarkdownView, { target: root, props: { blocks: renderBlocks(md), ontoggletask: (at: TaskPlace) => void asked.push(at) } }));
  await vi.waitFor(() => expect(root.querySelector('[data-task]')).toBeTruthy());
  const box = (text: string) => {
    const li = [...root.querySelectorAll('li')].reverse().find((l) => l.textContent?.includes(text))!;
    return li.querySelector<HTMLInputElement>('.md-task')!;
  };
  const click = (text: string): TaskPlace | undefined => (box(text).click(), asked.pop());
  return { root, box, click };
}
/** The lines a click on the task of `text` changes, as `n: line`. */
async function changed(md: string, text: string): Promise<string[]> {
  const at = (await page(md)).click(text);
  const r = at && taskStatusChanges(md, at, { symbol: 'x' });
  if (!r) return [];
  const was = md.split(/\r\n?|\n/);
  return applyChanges(md, r.changes).split(/\r\n?|\n/).flatMap((l, i) => (l === was[i] ? [] : [`${i}: ${l}`]));
}

describe('a click changes its own line', () => {
  it.each([
    ['an HTML comment', '<!--\n- [ ] alvo\n-->\n\n- [ ] alvo', '4: - [x] alvo'],
    ['a comment that never ends, after it', '- [ ] alvo\n\n<!--\n- [ ] alvo', '0: - [x] alvo'],
    ['an HTML block', '<div>\n- [ ] alvo\n</div>\n\n- [ ] alvo', '4: - [x] alvo'],
    ['indented code', 'texto\n\n    - [ ] alvo\n\n- [ ] alvo', '4: - [x] alvo'],
    ['indented code in a list', '- a\n\n      - [ ] alvo\n\n  - [ ] alvo', '4:   - [x] alvo'],
    ['fenced code', '```\n- [ ] alvo\n```\n\n- [ ] alvo', '4: - [x] alvo'],
    ['fenced code in a quote', '> ```\n> - [ ] alvo\n> ```\n>\n> - [ ] alvo', '4: > - [x] alvo'],
    ['a comment in a list', '- a\n  <!--\n  - [ ] alvo\n  -->\n  - [ ] alvo', '4:   - [x] alvo'],
    ['a line of a paragraph', 'texto\n2. [ ] alvo\n\n- [ ] alvo', '3: - [x] alvo'],
    ['frontmatter-like text', '# T\n\n- [ ] um\n- [ ] alvo', '3: - [x] alvo'],
  ])('after %s', async (_name, md, line) => {
    expect(await changed(md, 'alvo')).toEqual([line]);
  });

  it.each([
    ['in a quote', '> - [ ] um\n> - [ ] alvo', '1: > - [x] alvo'],
    ['in a quote in a quote', '> a\n>\n> > - [ ] um\n> > - [ ] alvo', '3: > > - [x] alvo'],
    ['in a list in a list', '- [ ] um\n  - [/] dois\n    1. [ ] alvo', '2:     1. [x] alvo'],
    ['two bullets on a line', '- [ ] um\n- - [ ] alvo', '1: - - [x] alvo'],
    ['with tabs', '-\t[ ] um\n\t- [ ] alvo', '1: \t- [x] alvo'],
    ['in a loose list', '- [ ] um\n\n  mais\n\n- [ ] alvo\n\n  fim', '4: - [x] alvo'],
    ['in a callout', '> [!note] t\n> - [ ] um\n> - [ ] alvo', '2: > - [x] alvo'],
    ['in a folded callout, on the line with its id', '> [!tip]- t\n> texto\n>\n> - [ ] alvo ^c1', '3: > - [x] alvo ^c1'],
    ['in a callout in a list', '- a\n\n  > [!note] t\n  > - [ ] alvo', '3:   > - [x] alvo'],
    ['with another status', '- [ ] um\n- [/] alvo', '1: - [x] alvo'],
    ['with a modifier', '- [ ] um\n- [ !] alvo', '1: - [x!] alvo'],
    ['after a footnote', 'a[^1]\n\n[^1]: nota\n\n- [ ] alvo', '4: - [x] alvo'],
    ['in a list a footnote is written in', '- [ ] um[^1]\n[^1]: nota\n- [ ] alvo', '2: - [x] alvo'],
    ['with CRLF', '# T\r\n\r\n- [ ] um\r\n- [ ] alvo\r\n', '3: - [x] alvo'],
  ])('%s', async (_name, md, line) => {
    expect(await changed(md, 'alvo')).toEqual([line]);
  });

  it('every task drawn has a place, and nothing else has one', async () => {
    const md = '- [ ] um\n  - [/] dois\n\n<!--\n- [ ] não\n-->\n\n> [!note] t\n> - [x!] três\n\n1. [-] quatro\n\n   mais\n\n    - [ ] cinco';
    const { root } = await page(md);
    const boxes = [...root.querySelectorAll('.md-task')];
    expect(boxes.map((b) => taskPlaceOf(b)?.line)).toEqual(drawnTasks(md).map((p) => p.line));
    expect(boxes.every((b) => taskPlaceOf(b))).toBe(true);
    expect(root.innerHTML).not.toContain('data-lumi-task');
  });

  it('a quote the lexer reads with other lines: shown, and no click can hit a neighbour', async () => {
    const md = '-->a\n  - [x] b\n> > - [ ] c\n> d\ne\n\t- [ ] alvo\n* [ ] alvo\n  - [x] alvo\n# i';
    const { root } = await page(md);
    for (const box of root.querySelectorAll('.md-task')) {
      const at = taskPlaceOf(box);
      if (at) expect(box.closest('li')!.textContent).toContain(at.text.replace(/^.*\] /, ''));
      else expect(box.hasAttribute('disabled')).toBe(true);
    }
    expect(await changed(md, 'alvo')).toEqual([]);
  });

  it('any mix of blocks: a box has the place of its own text, or none', () => {
    const starts = ['- [ ] ', '> - [ ] ', '> ', '  - [x] ', '1. [/] ', '    - [ ] ', '<!--', '-->', '```', '', '', 'text ', '> [!note] ', '> > - [ ] ', '- ', '\t- [ ] ', '- - [ ] ', '[^1]: - [ ] ', '> ```', '<div>', '</div>', '# '];
    let seed = 7;
    const next = (n: number) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 4) % n;
    const wrong: string[] = [];
    let [boxes, none] = [0, 0];
    for (let i = 0; i < 1000; i++) {
      const md = Array.from({ length: 2 + next(9) }, (_, k) => `${starts[next(starts.length)]}w${k}w`).join('\n');
      const at = drawnTasks(md);
      for (const b of renderBlocks(md)) {
        const el = document.createElement('div');
        el.innerHTML = b.html;
        for (const box of el.querySelectorAll('.md-task')) {
          boxes++;
          const p = b.tasks?.[Number(box.getAttribute('data-task-at') ?? NaN)];
          if (!p) none++;
          else if (!box.closest('li')!.textContent!.trim().startsWith(p.text.replace(/^.*\] /, '')) || !at.some((x) => x.line === p.line)) wrong.push(md);
        }
      }
    }
    expect(wrong).toEqual([]);
    expect(boxes).toBeGreaterThan(500);
    expect(none / boxes).toBeLessThan(0.02);
  });

  it('a hidden title does not move the tasks', () => {
    const md = '# Título\n\n- [ ] um\n- [ ] alvo';
    const at = renderBlocks(hideTitleH1(md, 'Título')).flatMap((b) => b.tasks ?? [])[1]!;
    expect(md.slice(taskAtPlace(md, at)!.box - 3)).toBe('- [ ] alvo');
  });

  it('typing above with a document cache moves the places with the lines', () => {
    const cache = createDocRenderCache();
    for (const md of ['a\n\n- [ ] x\n\n> [!note] t\n> - [ ] y', 'a\nb\nc\n\n- [ ] x\n\n> [!note] t\n> - [ ] y', 'c\n\n<!--\n- [ ] x\n-->\n\n- [ ] x\n\n> [!note] t\n> - [ ] y']) {
      expect(renderBlocks(md, { cache }).flatMap((b) => b.tasks ?? [])).toEqual(drawnTasks(md));
      expect(renderBlocks(md, { cache })).toEqual(renderBlocks(md));
    }
  });
});

describe('the places a page keeps between keystrokes', () => {
  it('follow every edit exactly as a first render would, footnotes included', () => {
    const parts = ['# T', '- [ ] um\n- [x] dois\n  - [ ] filha', 'texto', '> [!note] n\n> - [ ] citada', '- item\n- outro', '- [ ] fim[^a]', '[^a]: nota\n    - [ ] na nota'];
    const cache = createDocRenderCache();
    const seen: string[] = [parts.join('\n\n')];
    for (let i = 0; i < parts.length; i++) {
      seen.push(['novo', ...parts.slice(0, i), parts[i] + '!', ...parts.slice(i + 1)].join('\n\n')); // edited, and all of it moved
      seen.push(parts.filter((_, n) => n !== i).join('\n\n')); // gone
      seen.push([...parts.slice(i), ...parts.slice(0, i)].join('\n\n')); // another order
      seen.push(parts.join('\n\n').replace('- [ ] um', '- [/] um')); // another status on the same line
    }
    for (const md of seen) {
      expect(renderBlocks(md, { cache })).toEqual(renderBlocks(md));
      expect(renderBlocks(md, { cache }).flatMap((b) => b.tasks ?? []).filter(Boolean)).toEqual(drawnTasks(md));
    }
  });

  it('hold in random notes under random edits, odd quotes, tabs and footnotes included', () => {
    let seed = 7;
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const bits = ['- [ ] a', '- [x] b\n\t- [ ] c', '> - [ ] d\nsolta', '> [!note] t\n> - [ ] e ^id', '1. [/] f\n\n   - [ ] g', 'texto\n- [ ] h', '    - [ ] cod', '<!--\n- [ ] i\n-->', '```\n- [ ] j\n```', 'k[^n]', '[^n]: nota\n    - [ ] l', '> > - [ ] m\n>\n> n', '- [ ]\n- [ ] o  ', ''];
    for (let doc = 0; doc < 40; doc++) {
      const cache = createDocRenderCache();
      const parts = Array.from({ length: 3 + rnd(7) }, () => bits[rnd(bits.length)]);
      for (let step = 0; step < 12; step++) {
        const at = rnd(parts.length);
        if (rnd(3) === 0) parts.splice(at, 1, bits[rnd(bits.length)]);
        else if (rnd(2)) parts.splice(at, 0, bits[rnd(bits.length)]);
        else parts[at] = parts[at].slice(0, rnd(parts[at].length + 1)) + ['x', '\n', '- ', '>', ' '][rnd(5)] + parts[at].slice(rnd(parts[at].length + 1));
        const md = parts.join(['\n\n', '\n'][rnd(2)]);
        const places = (o?: Parameters<typeof renderBlocks>[1]) => renderBlocks(md, o).map((b) => [b.line, b.tasks ?? []]);
        expect(places({ cache }), JSON.stringify(md)).toEqual(places());
      }
    }
  });

  it('a definition written inside a list moves the tasks below it, though the block reads the same', () => {
    const cache = createDocRenderCache();
    const places = (md: string) => renderBlocks(md, { cache }).flatMap((b) => b.tasks ?? []).map((p) => p?.line);
    expect(places('- [ ] a\n- [ ] x\n- [ ] x')).toEqual([0, 1, 2]);
    expect(places('- [ ] a\n[^1]: n\n- [ ] x\n- [ ] x')).toEqual([0, 2, 3]);
    expect(places('- [ ] a\n- [ ] x\n[^1]: n\n- [ ] x')).toEqual([0, 1, 3]);
    expect(places('- [ ] a\n- [ ] x\n- [ ] x')).toEqual([0, 1, 2]);
  });

  it('a new status registry reaches the blocks already read', () => {
    const cache = createDocRenderCache();
    const md = '- [/] um\n\n> - [/] dois';
    const checked = () => renderBlocks(md, { cache }).map((b) => / checked/.test(b.html));
    try {
      expect(checked()).toEqual([false, false]);
      setRenderTaskStatuses(DEFAULT_TASK_STATUSES.map((s) => (s.symbol === '/' ? { ...s, type: 'DONE' } : s)));
      expect(checked()).toEqual([true, true]);
      setRenderTaskStatuses(null);
      expect(checked()).toEqual([false, false]);
    } finally {
      setRenderTaskStatuses(null);
    }
  });

  it('a block that only moved leaves the places given out before as they were', () => {
    const cache = createDocRenderCache();
    const before = renderBlocks('# T\n\n- [ ] um', { cache }).flatMap((b) => b.tasks ?? []);
    const after = renderBlocks('# T\n\nmais\n\n- [ ] um', { cache }).flatMap((b) => b.tasks ?? []);
    expect([before[0]?.line, after[0]?.line]).toEqual([2, 4]);
  });
});

describe('a box that is no task of the page', () => {
  it.each([
    ['a span', '<span class="md-task" data-task-at="0">x</span>'],
    ['a status bullet', '<span class="md-task md-st md-st-bullet" role="img" aria-label="x">x</span>'],
    ['a checkbox', '<input type="checkbox" class="md-task">'],
    ['a checkbox in a list', '- <input type="checkbox"> x\n\ntexto'],
    ['a list in HTML', '<ul><li class="md-task-item" data-st-cp="120"><input type="checkbox" class="md-task" checked> x</li></ul>'],
    ['a number of its own', '<input type="checkbox" class="md-task" data-task="1" data-task-at="0">'],
    ['a guessed key', '<input type="checkbox" class="md-task" data-lumi-task=":0"> <span class="md-task" data-lumi-task="1:0">x</span>'],
    ['next to a real one', '- [ ] zero <span class="md-task" data-task-at="0">x</span>'],
  ])('%s written by the note', async (_name, html) => {
    const md = `${html}\n\ntexto\n\n- [ ] primeira\n- [ ] segunda`;
    const { root, click } = await page(md);
    for (const b of root.querySelectorAll<HTMLElement>('input[type=checkbox], span')) {
      if (!taskPlaceOf(b)) expect([b.hasAttribute('data-task'), b.hasAttribute('data-task-at'), b.tagName === 'SPAN' || b.hasAttribute('disabled')]).toEqual([false, false, true]);
    }
    expect(click('primeira')?.text).toBe('- [ ] primeira');
    expect(click('segunda')?.text).toBe('- [ ] segunda');
  });

  it('a form whose fields hide the form’s own properties breaks nothing', async () => {
    const form = (cls: string) => `<form class="${cls}"><input name="classList"><input name="getAttribute"></form>`;
    const { click } = await page(`${form('md-task')}\n\n${form('x')}\n\n- [ ] depois`);
    expect(click('depois')?.line).toBe(4);
  });

  it('a task already overdue keeps its look after the chips are read again', () => {
    const root = document.createElement('div');
    root.innerHTML = renderBlocks('- [ ] a 📅 2001-01-01')[0].html;
    refreshDateChips(root);
    expect(root.querySelector('.md-date')!.className).toContain('md-overdue');
  });

  it('a date chip of a task still turns overdue at midnight', () => {
    const root = document.createElement('div');
    root.innerHTML = renderBlocks('- [ ] pagar 📅 2030-01-10')[0].html;
    refreshDateChips(root, '2030-01-11');
    expect(root.querySelector('.md-date')!.className).toContain('md-overdue');
  });

  it('an embedded note’s tasks are not clicked, and do not move those of the page', async () => {
    const md = '> - [ ] antes\n>\n> ![[outra]]\n\n- [ ] depois';
    const { root, click } = await page(md);
    const blocks = renderBlocks(md);
    const embed = root.querySelector<HTMLElement>('.md-embed-note')!;
    embed.innerHTML = `<div class="md-tx"><div class="md-tx-body">${renderBlocks('- [ ] da outra').map((b) => `<div class="md-b">${b.html}</div>`).join('')}</div></div>`;
    enhanceRendered(embed.querySelector<HTMLElement>('.md-tx-body')!, { canToggle: false });
    enhanceRendered(root.querySelector<HTMLElement>('.md-body')!, { canToggle: true, blocks });
    const inner = embed.querySelector<HTMLInputElement>('.md-task')!;
    expect([taskPlaceOf(inner), inner.disabled]).toEqual([null, true]);
    expect(click('antes')?.line).toBe(0);
    expect(click('depois')?.line).toBe(4);
  });
});

describe('the text changed between drawing and the click', () => {
  const md = '# T\n\n- [ ] um\n- [ ] alvo\n- [ ] fim';
  const at = drawnTasks(md)[1];

  it.each([
    ['its status', md.replace('[ ] alvo', '[x] alvo')],
    ['its text', md.replace('alvo', 'alvo novo')],
    ['its place', md.replace('# T\n', '# T\n- [ ] outra\n')],
    ['it was deleted', md.replace('- [ ] alvo\n', '')],
    ['everything', ''],
  ])('%s: nothing is written', (_name, now) => {
    expect(taskStatusChanges(now, at, { cycle: true })).toBeNull();
  });

  it('elsewhere on later lines: it is still that task', () => {
    expect(taskStatusChanges(md + '\nmais', at, { cycle: true })?.changes).toHaveLength(1);
  });

  it('a text known to be behind: followed to its new line only when no other task reads the same', () => {
    const now = md.replace('# T\n', '# T\n\nnovo\n');
    expect(followTask(md, now, at)?.line).toBe(5);
    expect(followTask(md, md.replace('- [ ] alvo\n', '') + '\n\n<!--\n- [ ] alvo\n-->', at)).toBeNull();
    const twice = `${md}\n- [ ] alvo`;
    expect(followTask(twice, twice.replace('- [ ] alvo\n', ''), drawnTasks(twice)[3])).toBeNull();
    expect(followTask(md, `${now}\n- [ ] alvo`, at)).toBeNull();
  });

  it('two tasks that read the same: one standing where the other was is not it', () => {
    const drawn = '- [ ] pagar\n- [ ] pagar\n- [ ] fim';
    const [first, second] = drawnTasks(drawn);
    // Somebody removed the first: the second is on its line now.
    const now = '- [ ] outra\n- [ ] pagar\n- [ ] fim';
    expect(followTask(drawn, now, second)).toBeNull();
    expect(followTask(drawn, '- [ ] novo\n' + drawn, second)).toBeNull();
    // Nothing above it changed: still that one.
    expect(followTask(drawn, drawn + '\nmais', second)).toBe(second);
    expect(followTask(drawn, drawn.replace('fim', 'outro'), first)).toBe(first);
  });

  it('a refused click leaves the box as it was', async () => {
    const { box } = await page(md);
    box('alvo').click();
    await new Promise((r) => setTimeout(r));
    expect(box('alvo').checked).toBe(false);
  });
});

it('A-116: Enter held on a task mark changes the task once; Space stays the browser\'s', async () => {
  const root = document.body.appendChild(document.createElement('div'));
  const asked: TaskPlace[] = [];
  open.push(mount(MarkdownView, { target: root, props: { blocks: renderBlocks('- [ ] Edição\n'), ontoggletask: (at: TaskPlace) => void asked.push(at) } }));
  await vi.waitFor(() => expect(root.querySelector('[data-task]')).toBeTruthy());
  const press = (key: string, repeat = false) => {
    const e = new KeyboardEvent('keydown', { key, repeat, bubbles: true, cancelable: true });
    root.querySelector('[data-task]')!.dispatchEvent(e);
    return e;
  };
  press('Enter');
  for (let i = 0; i < 8; i++) press('Enter', true);
  expect(asked).toHaveLength(1);
  expect(press(' ', true).defaultPrevented).toBe(false);
});
