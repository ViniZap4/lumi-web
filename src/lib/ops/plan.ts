// Planner output shapes (SPEC-OPS §4.1, §4.4).

import type { Edit } from './edits.ts';
import type { MetaPatch } from './meta.ts';

/** A planner's raw output, in the coordinates of the planned text. */
export interface Plan {
  edits: Edit[];
  result?: unknown;
  meta?: MetaPatch;
}

/** A plan in wire form, with its inverse. */
export interface Output {
  edits: Edit[];
  inverse: Edit[];
  result?: unknown;
  meta?: MetaPatch;
  meta_inverse?: MetaPatch;
}

/** One note handed to a multi-note planner. */
export interface NoteIn {
  text: string;
  kind?: string;
  meta?: Record<string, unknown> | null;
}

/** The input of a multi-note planner: the notes it reads and the paths
 *  that exist in the book (create conflicts, numbering). */
export interface MultiIn {
  notes?: Record<string, NoteIn>;
  paths?: string[];
}

/** One note's part of a multi plan, in wire form. */
export interface Step {
  note: string;
  create?: boolean;
  /** note.move: the file is renamed to this path; the edits apply to its text. */
  move_to?: string;
  kind?: string;
  edits: Edit[];
  inverse: Edit[];
  meta?: MetaPatch;
  meta_inverse?: MetaPatch;
}

export interface MultiOutput {
  steps: Step[];
  result?: unknown;
}

/** A multi planner's raw step. */
export interface RawStep {
  note: string;
  create?: boolean;
  moveTo?: string;
  kind?: string;
  /** The text the edits apply to ("" for a create). */
  text: string;
  edits: Edit[];
  meta?: MetaPatch;
  /** Current meta, for the inverse. */
  cur?: Record<string, unknown> | null;
}
