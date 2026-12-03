// The book shell's template chooser, reachable from views that live
// outside its context (the kanban card detail's "Promover a nota"):
// the shell registers it; without one a promotion uses the folder rule.

export interface ChosenTemplate {
  path: string;
  name: string;
}

type Chooser = (title: string) => Promise<ChosenTemplate | null | undefined>;

let chooser: Chooser | null = null;

/** The shell registers its picker; returns an unregister. */
export function setTemplateChooser(fn: Chooser): () => void {
  chooser = fn;
  return () => {
    if (chooser === fn) chooser = null;
  };
}

/** A template for a promotion: the path, null = the folder's rule,
 *  undefined = cancelled. No shell: null. */
export function chooseTemplate(title: string): Promise<ChosenTemplate | null | undefined> {
  return chooser ? chooser(title) : Promise.resolve(null);
}
