// Does vim's jumplist (@replit/codemirror-vim) have an older (`dir` -1)
// or newer (+1) position than the cursor? `find` clamps at the ends, so
// an exhausted list answers the position we already stand on.
import { Vim } from '@replit/codemirror-vim';

type Pos = { line: number; ch: number };
type JumpList = { find(cm: unknown, offset: number): Pos | undefined };

export function jumpsLeft(cm: { getCursor(): Pos }, dir: 1 | -1): boolean {
  try {
    const jl = (Vim as unknown as { getVimGlobalState_?: () => { jumpList?: JumpList } }).getVimGlobalState_?.().jumpList;
    if (!jl) return false;
    const at = jl.find(cm, dir);
    const cur = cm.getCursor();
    return !!at && !(at.line === cur.line && at.ch === cur.ch);
  } catch {
    return true; // unknown engine: leave the key to vim
  }
}
