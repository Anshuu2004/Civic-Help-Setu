import { describe, it, expect } from 'vitest';
import { loadWorkspaces, validateWorkspace } from '../../services/recordWorkspaceService.js';

// Every definition in src/data/recordWorkspaces must pass the engine's checks:
// official https sources with dates, cited steps, neutral wording, an invented
// example that loads, and an uncertain route when every answer is "not sure".
const files = import.meta.glob('../recordWorkspaces/*.js', { eager: true });
const workspaces = loadWorkspaces();

describe('record workspace definitions', () => {
  it('are named after their file, with unique slugs and issues', () => {
    const slugs = Object.keys(files).map((p) => p.split('/').pop().replace(/\.js$/, ''));
    expect(workspaces.map((w) => w.slug).sort()).toEqual(slugs.sort());
    expect(new Set(workspaces.map((w) => w.issue)).size).toBe(workspaces.length);
  });

  for (const ws of workspaces) {
    it(`${ws.slug} passes validation`, () => {
      expect(validateWorkspace(ws)).toEqual([]);
    });
  }
});
