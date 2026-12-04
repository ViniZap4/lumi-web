import type { Catalog } from '../core.svelte.ts';
import type { messages } from './links.ts';

export default {
  copied: 'Link copied',
  clipboardUnavailable: 'Clipboard unavailable',
  skip: {
    missing: 'note not found',
    ambiguous: 'ambiguous (several notes with this name)',
    unsupported: 'can\'t be written as a link',
  },
  dialog: {
    convertTitle: 'Convert wikilinks to markdown links',
    scopeBook: 'Whole book · {title}',
    scopeNote: 'Note · {title}',
    links: {
      one: '{n} link',
      other: '{n} links',
    },
    becomes: {
      one: 'becomes',
      other: 'become',
    },
    sample: '[Title](<path.md>)',
    inNotes: 'in',
    hintBook: 'Explicit path: always opens the same note, in any markdown reader. One single change (Undo in the notice).',
    hintNote: 'Explicit path: always opens the same note, in any markdown reader. One single change (u undoes it).',
    none: 'No wikilinks to convert.',
    noneSafe: 'No wikilinks to convert safely.',
    skipped: {
      one: '{n} link stays as is',
      other: '{n} links stay as they are',
    },
    line: 'line {n}',
    moveTitle: 'Update {links} in {notes}',
    moveHint: 'Links pointing to this note (and its own, if it changed folders) are rewritten along with the change, in one single change you can undo.',
    rewrite: 'Update the links',
    convert: 'Convert',
    moveAndUpdate: 'Move and update',
    moveOnly: 'Move only',
  },
  convert: {
    unsupported: 'This server doesn\'t have the link converter yet (update lumi-server).',
    emptyResponse: 'empty response from the server',
    opFailed: 'The operation failed.',
    moveFailed: 'Couldn\'t move.',
    readOnly: 'Read-only book: nothing to convert.',
    openNote: 'Open a note to convert its links.',
    markdownOnly: 'Only markdown notes have wikilinks to convert.',
    bookOffline: 'Offline: the whole book converts only online.',
    readFailed: 'Couldn\'t read the links.',
    alreadyExplicit: 'already an explicit link',
    notConverted: 'Link not converted: {why}.',
    book: 'book',
    none: 'No links to convert.',
    converted: {
      one: '{n} link converted',
      other: '{n} links converted',
    },
    doneInNotes: '{links} in {notes}',
    withUndo: '{text} (u undoes)',
    failed: 'Couldn\'t convert the links.',
    readNoteFailed: 'Couldn\'t read the note.',
    notFound: 'Link not found in the note\'s text.',
    pointsTo: 'Link now points to {path}',
    moveNoteFailed: 'Couldn\'t move the note.',
  },
  move: {
    moved: {
      one: 'Note moved',
      other: '{n} notes moved',
    },
    updated: {
      one: '{n} link updated',
      other: '{n} links updated',
    },
  },
  copy: {
    unnamed: 'This note has no name for the link yet',
    noHeading: 'No heading at or above the cursor',
    noBlock: 'No block at the cursor',
    readOnly: 'This book is read-only: can\'t create the block\'s ^id.',
  },
  embed: {
    missing: 'not found: {target}',
  },
  ambiguousTitle: 'Ambiguous: {n} notes with this name — convert to an explicit link',
  usage: 'usage: :links convert [book]',
} satisfies Catalog<typeof messages>;
