import type { Catalog } from '../core.svelte.ts';
import type { messages } from './explorerPath.ts';

export default {
  path: {
    empty: 'empty path',
    tooLong: 'path is too long',
    control: 'control characters and backslashes are not allowed',
    dot: '“{seg}”: names cannot start with a dot',
    spaces: '“{seg}”: names cannot start or end with spaces',
    typeName: 'type a name (end with / for a folder)',
    isRoot: 'that resolves to the book root',
    noteName: 'the note needs a name',
    boardCanvas: 'a board is a markdown note: drop .canvas',
    typeNewName: 'type a new name',
    canvasExt: 'a canvas keeps its .canvas extension',
    typeFolderName: 'type a new folder name',
    folderInside: 'a folder cannot move inside itself',
  },
} satisfies Catalog<typeof messages>;
