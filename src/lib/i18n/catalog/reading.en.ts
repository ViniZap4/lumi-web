import type { Catalog } from '../core.svelte.ts';
import type { messages } from './reading.ts';

export default {
  mode: 'reading',
  region: 'Paced reading',
  pause: 'Pause',
  resume: 'Resume',
  exit: 'Leave reading',
  paused: 'paused',
  running: 'reading',
  done: 'end of note',
  progress: '{pct}%',
  left: '~{t} left',
  wpm: '{n} wpm',
  time: {
    seconds: '{n} s',
    minutes: '{m} min',
    minutesSeconds: '{m} min {s} s',
  },
  continue: 'Continue where you stopped ({ago})',
  continueKeys: 'Enter continues · Esc starts over',
  legend: {
    space: 'space',
    pause: 'pause',
    sentence: 'sentence',
    wpm: 'wpm',
    voice: 'voice',
    exit: 'exit',
  },
  toast: {
    noText: 'This note has no running text.',
    empty: 'Nothing to read in this note.',
    needsReader: 'Open the note in Reading to read with focus.',
    pacedOnly: 'This mode is coming soon. For now: Paced.',
    voiceSoon: 'Voice is coming soon.',
    bionicSoon: 'Bionic emphasis is coming soon.',
    aiOff: 'AI not configured · :settings ai',
    rampOn: 'Speed ramp on.',
    rampOff: 'Speed ramp off.',
    noLink: 'No link here.',
    wpm: '{n} words per minute',
  },
} satisfies Catalog<typeof messages>;
