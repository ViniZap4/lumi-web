import type { Catalog } from '../core.svelte.ts';
import type { messages } from './theme.ts';

export default {
  title: 'Themes',
  close: 'Close',
  mode: 'Mode',
  modes: { auto: 'Auto (system)', dark: 'Dark', light: 'Light' },
  dark: 'Dark theme',
  light: 'Light theme',
  inactive: '— not active in current mode',
  darkList: 'Dark themes',
  lightList: 'Light themes',
  filter: 'Filter themes',
  none: 'No theme found.',
  found: { one: '{n} theme found.', other: '{n} themes found.' },
  missing: '{id} is not on this device.',
  footer: '<kbd>/</kbd> filter · <kbd>j</kbd><kbd>k</kbd> move · <kbd>⏎</kbd> apply · <kbd>Esc</kbd> closes — changes apply instantly',
} satisfies Catalog<typeof messages>;
