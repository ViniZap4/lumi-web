import type { Catalog } from '../core.svelte.ts';
import type { messages } from './recurrence.ts';

export default {
  title: 'Repeat',
  presets: {
    day: 'Every day',
    weekday: 'Weekdays',
    weekdays: 'Every week on…',
    interval: 'Every N…',
    month: 'Every month',
    monthDay: 'Every month on day…',
    year: 'Every year',
    none: "Don't repeat",
  },
  every: 'Every',
  units: {
    day: { one: 'day', other: 'days' },
    week: { one: 'week', other: 'weeks' },
    month: { one: 'month', other: 'months' },
    year: { one: 'year', other: 'years' },
  },
  weekdaysShort: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  weekdaysLong: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  monthDay: 'Day of the month',
  monthDayNote: 'repeats on the due day',
  whenDone: 'From completion',
  preview: 'Next: {dates}',
  previewNone: 'No upcoming dates',
  previewClear: 'The task stops repeating',
  dueToday: 'No due date: due becomes today',
  pickDays: 'Pick at least one day',
  write: 'Apply',
  cancel: 'Cancel',
  legend: {
    move: 'preset',
    open: 'options',
    digits: 'N',
    toggle: 'day',
    done: 'completion',
    write: 'apply',
    cancel: 'cancel',
  },
} satisfies Catalog<typeof messages>;
