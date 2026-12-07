import { beforeEach, describe, expect, it } from 'vitest';
import { projectFoldersOf } from './hidden-folders.svelte.ts';

describe('hidden project folders', () => {
  beforeEach(() => localStorage.clear());
  it('hides only on model 2, with the configured names', () => {
    expect(projectFoldersOf(null)).toEqual([]);
    expect(projectFoldersOf({ projects: { model: 1 } })).toEqual([]);
    expect(projectFoldersOf({ projects: { model: 2 } })).toEqual(['Issues', 'Ciclos', 'Releases']);
    expect(projectFoldersOf({ projects: { model: 2, folders: { issues: 'Tarefas/', cycles: 'Sprints' } } })).toEqual(['Tarefas', 'Sprints', 'Releases']);
  });
});
