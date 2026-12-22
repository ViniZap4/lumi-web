import { EditorState, type EditorStateConfig } from '@codemirror/state';
import { ensureSyntaxTree } from '@codemirror/language';

/** An editor state whose `syntaxTree` covers the whole text. `create` parses
 *  for 20 ms at most, so on a busy machine it may stop half way; and what
 *  `ensureSyntaxTree` parses after that is seen only by the next state. */
export function parsedState(config: EditorStateConfig): EditorState {
  const state = EditorState.create(config);
  if (!ensureSyntaxTree(state, state.doc.length, 60_000)) throw new Error('the text was not parsed');
  return state.update({}).state;
}
