// Where a note's properties sit (docs/SPEC-QUADRO-VIVO.md §11.1,
// SPEC-PROPRIEDADES §7, the quiet note). Closed by default everywhere: one
// quiet line under the title. `Space v p` opens the grid in place of the
// line; open / closed is remembered per device and per context (the issue
// panel, a board card's panel, a whole note), never per note. The device preference `lateral` puts the
// open grid in a 280 px right rail when a whole note is wide enough; the
// panel never shows the rail.

export type PropsPlace = 'line' | 'lateral';
export type PropsContext = 'panel' | 'note' | 'card';

/** A whole note at least this wide (px) may take the rail. */
export const RAIL_MIN = 1100;
/** The full-screen panel takes the rail from this width. */
export const ZOOM_RAIL_MIN = 720;

/** The open grid goes to the rail (else in place of the line). */
export function railed(place: PropsPlace, o: { panel: boolean; zoomed?: boolean; width: number }): boolean {
  if (place !== 'lateral') return false;
  if (o.panel) return !!o.zoomed && o.width >= ZOOM_RAIL_MIN;
  return o.width >= RAIL_MIN;
}

const PLACE_KEY = 'lumi.note.props.place';
const OPEN_KEY = 'lumi.note.props.open:';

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

class NoteProps {
  place = $state<PropsPlace>(read(PLACE_KEY) === 'lateral' ? 'lateral' : 'line');
  private open = $state<Record<PropsContext, boolean>>({ panel: read(OPEN_KEY + 'panel') === '1', note: read(OPEN_KEY + 'note') === '1', card: read(OPEN_KEY + 'card') === '1' });

  setPlace(p: PropsPlace): void {
    this.place = p;
    write(PLACE_KEY, p);
  }
  isOpen(c: PropsContext): boolean {
    return this.open[c];
  }
  setOpen(c: PropsContext, on: boolean): void {
    this.open[c] = on;
    write(OPEN_KEY + c, on ? '1' : '0');
  }
  toggle(c: PropsContext): void {
    this.setOpen(c, !this.open[c]);
  }
}

/** Keys of earlier placements (the issue rail, the panel disclosure): gone. */
const DEAD = ['lumi.issue.props.place', 'lumi.issue.props.rail', 'lumi.panel.props'];
try {
  for (const k of DEAD) localStorage.removeItem(k);
} catch {
  /* storage unavailable */
}

export const noteProps = new NoteProps();
