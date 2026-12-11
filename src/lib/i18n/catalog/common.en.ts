import type { Catalog } from '../core.svelte.ts';
import type { messages } from './common.ts';

export default {
  language: {
    title: 'Idioma / Language',
    desc: 'Automatic follows the browser language: Portuguese for pt, English for everything else. Applies right away.',
    auto: 'Automatic',
    ptBR: 'Português (Brasil)',
    en: 'English',
  },
  action: {
    cancel: 'Cancel',
    close: 'Close',
    save: 'Save',
    open: 'Open',
    delete: 'Delete',
    retry: 'Try again',
    confirm: 'Confirm',
    undo: 'Undo',
    back: 'Back',
    create: 'Create',
    rename: 'Rename',
    copy: 'Copy',
  },
  reltime: {
    now: 'now',
    minutes: '{n} min ago',
    hours: '{n} h ago',
    yesterday: 'yesterday',
    days: '{n} days ago',
  },
  date: {
    today: 'today',
    tomorrow: 'tomorrow',
    yesterday: 'yesterday',
    repeat: { day: 'daily', week: 'weekly', month: 'monthly', year: 'yearly', weekday: 'weekdays', every: 'every {n} {unit}', units: { day: 'days', week: 'weeks', month: 'months', year: 'years' }, whenDone: '{rule} after done' },
    monthsShort: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
    monthsLong: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
    weekdaysLong: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
    weekdaysShort: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    dayMonth: '{month} {d}',
    dayMonthYear: '{month} {d}, {y}',
    dayMonthLong: '{month} {d}',
    fullDate: '{weekday}, {month} {d}, {y}',
    monthYear: '{month} {y}',
  },
  count: {
    notes: { one: '{n} note', other: '{n} notes' },
    books: { one: '{n} book', other: '{n} books' },
    items: { one: '{n} item', other: '{n} items' },
  },
} satisfies Catalog<typeof messages>;
