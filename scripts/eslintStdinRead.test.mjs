import { describe, expect, it } from 'vitest';
import { reportedOn } from './eslintGuardHarness.mjs';

describe('the guard on a synchronous read of stdin', () => {
  it.each([
    'scripts/githooks/prePush.mjs',
    'scripts/e2e/outliner.mjs',
    'scripts/e2e/clickTravelScenario.mjs',
  ])('refuses it in %s', async (script) => {
    expect(await reportedOn("readFileSync(0, 'utf8');", script)).toEqual(['no-restricted-syntax']);
  });

  it('refuses it through the default import of node:fs', async () => {
    expect(await reportedOn("fs.readFileSync(0, 'utf8');", 'scripts/githooks/prePush.mjs')).toEqual([
      'no-restricted-syntax',
    ]);
  });

  it('accepts the read of a file by its path', async () => {
    expect(await reportedOn("readFileSync(path, 'utf8');", 'scripts/githooks/prePush.mjs')).toEqual([]);
  });
});
