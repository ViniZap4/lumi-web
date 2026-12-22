import { afterEach, expect, it, vi } from 'vitest';
import { EditorState } from '@codemirror/state';
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { parsedState } from '../test/parsed-state.ts';

afterEach(() => vi.restoreAllMocks());

it('a state for tests is parsed to the end however busy the machine is', () => {
  let now = 0;
  vi.spyOn(Date, 'now').mockImplementation(() => (now += 25)); // each look at the clock: the 20 ms are over
  const config = { doc: 'x\n\n- [ ] a\n- [x] b\n', extensions: [markdown({ base: markdownLanguage })] };
  const plain = EditorState.create(config);
  ensureSyntaxTree(plain, plain.doc.length, 60_000);
  expect(syntaxTree(plain).length).toBeLessThan(plain.doc.length); // why the helper exists
  const st = parsedState(config);
  expect(syntaxTree(st).length).toBe(st.doc.length);
});
