import { describe, expect, it } from 'vitest';
import { reachesGodotTests } from './godotRefScope.mjs';

describe('reachesGodotTests', () => {
  it.each([
    ['a file the real-Godot tests read', 'scripts/godot-ref/run.mjs'],
    ['the workflow that defines the run', '.github/workflows/ci.yml'],
    ['an action of the workflow', '.github/actions/setup/action.yml'],
    ['the lockfile, which names what the run installs', 'pnpm-lock.yaml'],
    ['the image the job runs in', '.github/ci-image/Dockerfile'],
  ])('is true for %s', (_, path) => {
    expect(reachesGodotTests(path)).toBe(true);
  });

  it.each(['packages/textscene-core/src/r3f/TscnCanvas.tsx', '.github/workflows/pages.yml', 'README.md'])(
    'is false for %s',
    (path) => {
      expect(reachesGodotTests(path)).toBe(false);
    }
  );
});
