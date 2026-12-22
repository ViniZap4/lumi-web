// @vitest-environment jsdom
// Task statuses on the web (SPEC-PROJECTS §2, §4): icon/tone mapping,
// the marker helpers, the status picker's keyboard, the Live Preview
// click (one ranged change, one undo step) and the renderer's classes.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { ensureSyntaxTree } from '@codemirror/language';
import { history, undo } from '@codemirror/commands';
import { STATUS_ICON_PATH, STATUS_TONE_VAR, iconToken, toneToken, statusCSS, iconDataURI } from './task-status-icons.ts';
import { DEFAULT_TASK_STATUSES, DEFAULT_STATUS_SET, StatusSet } from '@lumi/lfm/status';
import { renderMarkdown, renderBlocks, taskMarkerInfo, taskToggle, taskCycle, setRenderTaskStatuses, renderTaskStatuses } from './markdown.ts';
import { applyChanges, markerChanges, taskStatusChanges, statusToast } from './task-status-edit.ts';
import { drawnTasks } from './markdown.ts';
import { openStatusPicker, isStatusPickerOpen } from './status-picker.ts';
import { livePreview, liveTaskStatuses, loadTasks, taskMarkerOnLine } from './live-preview.ts';

afterEach(() => setRenderTaskStatuses(null));

describe('icons and tones', () => {
  it('every default status has a drawn icon and a mapped tone', () => {
    for (const s of DEFAULT_TASK_STATUSES) {
      expect(STATUS_ICON_PATH[s.icon!], s.icon).toBeTruthy();
      expect(STATUS_TONE_VAR[s.tone!], s.tone).toBeTruthy();
    }
    expect(Object.keys(STATUS_ICON_PATH)).toHaveLength(16);
  });
  it('unknown or unsafe tokens fall back', () => {
    expect(iconToken('nope')).toBe('circle');
    expect(iconToken('a"b')).toBe('circle');
    expect(toneToken(undefined)).toBe('muted');
    expect(toneToken('danger')).toBe('danger');
  });
  it('the stylesheet maps every icon and tone class; data URIs are quote-safe', () => {
    const css = statusCSS();
    expect(css).toContain('.md-st-i-half{--st-icon:url("data:image/svg+xml,');
    expect(css).toContain('.md-st-t-danger{--st-tone:var(--color-error)}');
    // No raw quote inside the URI: the CSS string stays well-formed.
    expect(iconDataURI('star').slice(5, -2)).not.toMatch(/['"]/);
  });
});

describe('markers in the source', () => {
  const src = '- [ ] a\n- [/] b\n- [x!] c\n- [i] d\n```\n- [ ] code\n```\n> - [-] q\n';
  it('lists every marker with its status and modifier (code skipped)', () => {
    expect(taskMarkerInfo(src).map((m) => [src[m.box], m.symbol, m.modifier])).toEqual([
      [' ', ' ', ''],
      ['/', '/', ''],
      ['x', 'x', '!'],
      ['i', 'i', ''],
      ['-', '-', ''],
    ]);
  });
  it('toggle: open → x, done/cancelled → space, NON_TASK refused; modifier untouched', () => {
    expect(taskToggle(src, 1)).toEqual({ from: taskMarkerInfo(src)[1].box, to: taskMarkerInfo(src)[1].box + 1, insert: 'x' });
    expect(taskToggle(src, 2)?.insert).toBe(' ');
    expect(taskToggle(src, 3)).toBeNull();
    expect(taskToggle(src, 4)?.insert).toBe(' ');
  });
  it('cycle follows next; a NON_TASK cycles to itself (no change)', () => {
    expect(taskCycle(src, 0)?.insert).toBe('/'); // [ ] → [/] (SPEC-QUADRO-VIVO §9.1)
    expect(taskCycle(src, 4)?.insert).toBe(' ');
    expect(taskCycle(src, 3)).toBeNull();
  });
  it('a picked status and modifier are minimal changes', () => {
    const r = taskStatusChanges(src, drawnTasks(src)[2], { symbol: '/', modifier: '' })!;
    expect(r.changes).toHaveLength(2);
    expect(applyChanges(src, r.changes).split('\n')[2]).toBe('- [/] c');
    const m = taskMarkerInfo(src)[0];
    expect(applyChanges(src, markerChanges(m, { modifier: '?' })).split('\n')[0]).toBe('- [ ?] a');
    expect(statusToast('x')).toBe('Tarefa concluída.');
    expect(statusToast('/')).toBe('Tarefa: Em andamento.');
  });
  it('a custom registry changes the cycle', () => {
    const set = new StatusSet([...DEFAULT_TASK_STATUSES.map((s) => (s.symbol === ' ' ? { ...s, next: '/' } : s))]);
    expect(taskCycle('- [ ] a', 0, set)?.insert).toBe('/');
  });
});

describe('renderer', () => {
  it('status markers carry icon/tone classes, done-ness and the modifier', () => {
    const html = renderMarkdown('- [/] wip\n- [-] gone\n- [x!] big\n- [i] note\n- [ ] plain\n');
    expect(html).toContain('class="md-task md-st md-st-i-half md-st-t-accent"');
    expect(html).toMatch(/md-st-cancelled done" data-st-cp="45"/);
    expect(html).toMatch(/data-st-cp="120" data-mod="!"/);
    expect(html).toContain('md-st-bullet');
    expect(html).toContain('<li class="md-task-item"><input type="checkbox" class="md-task"');
  });
  it('a custom registry re-renders (new cache key)', () => {
    const before = renderMarkdown('- [?] q\n');
    setRenderTaskStatuses(DEFAULT_TASK_STATUSES.map((s) => (s.symbol === '?' ? { ...s, type: 'NON_TASK', next: '?' } : s)));
    const after = renderMarkdown('- [?] q\n');
    expect(before).toContain('<input');
    expect(after).toContain('md-st-bullet');
  });
  it('a cross-book pane renders with its book’s registry; the open book’s stays on screen', () => {
    const other = DEFAULT_TASK_STATUSES.map((s) => (s.symbol === '/' ? { ...s, name: 'Revisão', icon: 'eye' } : s));
    const html = (bs: { html: string }[]) => bs.map((b) => b.html).join('');
    const pane = html(renderBlocks('- [/] wip\n', { taskStatuses: other }));
    const home = html(renderBlocks('- [/] wip\n'));
    expect(pane).toContain('md-st-i-eye');
    expect(home).toContain('md-st-i-half');
    expect(renderTaskStatuses().of('/').icon).toBe('half');
    // The same registry keeps its cache key: swapping back and forth re-renders nothing new.
    expect(html(renderBlocks('- [/] wip\n', { taskStatuses: other }))).toBe(pane);
  });
});

describe('status picker', () => {
  const open = (current = { symbol: ' ', modifier: '' }) => openStatusPicker({ x: 10, y: 10, set: DEFAULT_STATUS_SET, current });
  const key = (k: string) => document.querySelector('.st-picker')!.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));

  it('lists the statuses and the modifiers; j/k + Enter picks', async () => {
    const p = open();
    expect(document.querySelectorAll('.st-picker-row').length).toBe(16 + 3);
    key('j');
    key('j');
    key('Enter');
    expect(await p).toEqual({ symbol: '/' });
    expect(isStatusPickerOpen()).toBe(false);
  });
  it('a symbol key picks; ! toggles the modifier; Esc dismisses', async () => {
    let p = open();
    key('-');
    expect(await p).toEqual({ symbol: '-' });
    p = open({ symbol: 'x', modifier: '!' });
    key('!');
    expect(await p).toEqual({ modifier: '' });
    p = open();
    key('Escape');
    expect(await p).toBeNull();
    expect(document.querySelector('.st-picker')).toBeNull();
  });
});

describe('Live Preview marker', () => {
  beforeAll(() => loadTasks());
  function mount(doc: string) {
    const view = new EditorView({
      state: EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage }), livePreview(), history()] }),
      parent: document.body,
    });
    ensureSyntaxTree(view.state, view.state.doc.length, 5000);
    view.dispatch({ selection: { anchor: doc.length } });
    return view;
  }

  it('draws a status icon with its modifier badge', () => {
    const v = mount('- [/!] wip\n- [ ] a\n\nend');
    const box = v.dom.querySelector('.cm-lp-checkbox.md-st');
    expect(box?.className).toContain('md-st-i-half');
    expect(box?.parentElement?.getAttribute('data-mod')).toBe('!');
    v.destroy();
  });

  it('a click advances the status in one ranged change and one undo step', () => {
    const doc = '- [/!] wip\n- [ ] a\n\nend';
    const v = mount(doc);
    const changes: string[] = [];
    const box = v.dom.querySelector<HTMLElement>('.cm-lp-checkbox.md-st')!;
    const orig = v.dispatch.bind(v);
    v.dispatch = ((...a: Parameters<typeof v.dispatch>) => {
      const spec = a[0] as { changes?: unknown };
      if (spec && spec.changes) changes.push(JSON.stringify(spec.changes));
      return orig(...a);
    }) as typeof v.dispatch;
    box.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
    expect(v.state.doc.toString()).toBe('- [x!] wip\n- [ ] a\n\nend');
    expect(changes).toEqual([JSON.stringify([{ from: 3, to: 4, insert: 'x' }])]);
    undo(v);
    expect(v.state.doc.toString()).toBe(doc);
    v.destroy();
  });

  it('a cross-book editor draws its book’s registry (liveTaskStatuses)', () => {
    const other = DEFAULT_TASK_STATUSES.map((s) => (s.symbol === '/' ? { ...s, icon: 'eye' } : s));
    const doc = '- [/] wip\n\nend';
    const view = new EditorView({
      state: EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage }), livePreview(), liveTaskStatuses.of(() => other), history()] }),
      parent: document.body,
    });
    ensureSyntaxTree(view.state, view.state.doc.length, 5000);
    view.dispatch({ selection: { anchor: doc.length } });
    expect(view.dom.querySelector('.cm-lp-checkbox.md-st')?.className).toContain('md-st-i-eye');
    expect(renderTaskStatuses().of('/').icon).toBe('half');
    view.destroy();
  });

  it('gS finds the marker of the caret line', () => {
    const v = mount('text\n- [?] ask\n');
    expect(taskMarkerOnLine(v.state.doc, 7)).toBe(7);
    expect(taskMarkerOnLine(v.state.doc, 1)).toBeNull();
    v.destroy();
  });
});
