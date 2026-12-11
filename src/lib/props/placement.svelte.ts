// Where an issue shows its properties (SPEC-QUADRO-VIVO §11,
// SPEC-PROPRIEDADES §9.1). Two contexts:
//
// - `panel`: the issue panel (docked or floating) is already a side
//   column, so the properties are always the compact top line (wrapping
//   chips), never a second column. `Space v p` folds / unfolds the
//   secondary properties there (`z a`).
// - `full` ("nota inteira"): the panel in full screen (`Ctrl-w z`) or a
//   pane at least PANE_RAIL_MIN px wide. The device's placement applies
//   (rail by default, or the top line) and `Space v p` hides / shows them.
//
// Placement and the hidden state are remembered per device and apply to
// the `full` context only.

export type PropsPlace = 'rail' | 'top';
export type PropsContext = 'panel' | 'full';

/** A pane at least this wide (px) is a whole note: the rail is allowed. */
export const PANE_RAIL_MIN = 1100;
/** A full-screen panel narrower than this keeps the top line. */
export const ZOOM_RAIL_MIN = 720;

export function propsContext(o: { inPanel: boolean; zoomed: boolean; width: number }): PropsContext {
  if (o.inPanel) return o.zoomed && o.width >= ZOOM_RAIL_MIN ? 'full' : 'panel';
  return o.width >= PANE_RAIL_MIN ? 'full' : 'panel';
}

/** What a surface shows: `rail`, `top` or `hidden`. The docked panel
 *  never hides or moves them; a pane of any width honours the hidden
 *  state, and only a whole note gets the rail. */
export function propsLayout(context: PropsContext, place: PropsPlace, shown: boolean, pane = false): 'rail' | 'top' | 'hidden' {
  if (context === 'panel' && !pane) return 'top';
  if (!shown) return 'hidden';
  return context === 'full' ? place : 'top';
}

const PLACE_KEY = 'lumi.issue.props.place';
const SHOWN_KEY = 'lumi.issue.props.rail';

function read(k: string): string | null {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}
function write(k: string, v: string): void {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* storage unavailable */
  }
}

/** The device's whole-note preference, shared by the panel and panes. */
class IssuePropsPrefs {
  place = $state<PropsPlace>(read(PLACE_KEY) === 'top' ? 'top' : 'rail');
  shown = $state(read(SHOWN_KEY) !== '0');

  setPlace(p: PropsPlace): void {
    this.place = p;
    write(PLACE_KEY, p);
    if (!this.shown) this.setShown(true);
  }
  setShown(on: boolean): void {
    this.shown = on;
    write(SHOWN_KEY, on ? '1' : '0');
  }
  toggleShown(): void {
    this.setShown(!this.shown);
  }
}

export const issueProps = new IssuePropsPrefs();
