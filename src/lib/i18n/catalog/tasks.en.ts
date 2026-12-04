import type { Catalog } from '../core.svelte.ts';
import type { messages } from './tasks.ts';

export default {
  statusNames: {
    ' ': 'To do',
    x: 'Done',
    '/': 'In progress',
    '-': 'Cancelled',
    '>': 'Deferred',
    '<': 'Scheduled',
    '!': 'Important',
    '?': 'Question',
    '*': 'Highlight',
    '"': 'Quote',
    i: 'Info',
    b: 'Bookmark',
    I: 'Idea',
    p: 'Pros',
    c: 'Cons',
    l: 'Location',
  },
  modifiers: { '!': 'Important', '?': 'Question', '*': 'Highlight' },
  modifiersLower: { '!': 'important', '?': 'question', '*': 'highlight' },
  picker: {
    label: 'Task status',
    status: 'Status',
    modifier: 'Modifier',
    noModifier: 'No modifier',
    remove: '{name} (remove)',
  },
  inProgress: 'in progress',
  icons: {
    circle: 'Circle', check: 'Check', half: 'Half', cancel: 'Cancel', forward: 'Forward', calendar: 'Calendar',
    alert: 'Alert', question: 'Question', star: 'Star', quote: 'Quote', info: 'Info', bookmark: 'Bookmark',
    idea: 'Idea', 'thumbs-up': 'Thumbs up', 'thumbs-down': 'Thumbs down', pin: 'Pin',
  },
  tones: {
    muted: 'Muted', primary: 'Primary', accent: 'Accent', success: 'Success', warning: 'Warning', danger: 'Danger', info: 'Info', secondary: 'Secondary',
  },
} satisfies Catalog<typeof messages>;
