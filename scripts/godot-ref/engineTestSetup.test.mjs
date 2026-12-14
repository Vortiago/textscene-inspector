import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { GODOT_VERSION } from '../godotVersion.mjs';
import { checkEngineVersion } from './engineTestSetup.mjs';

const executable = '/preferred/bin/godot';
const version = `${GODOT_VERSION}.stable`;

it('matches the stable binary installed by the CI image', () => {
  const dockerfile = readFileSync(new URL('../../.github/ci-image/Dockerfile', import.meta.url), 'utf8');
  expect(dockerfile.split(/\r?\n/)).toContain(`ARG ENGINE_VERSION=${GODOT_VERSION}-stable`);
});

it('probes the selected binary and accepts the pinned release with build metadata', () => {
  const run = vi.fn(() => ({ status: 0, stdout: version + '.official.7d41c59c4\n' }));
  checkEngineVersion(executable, run);
  expect(run).toHaveBeenCalledWith(executable, ['--version'], expect.anything());
});

it.each(['4.6.30.stable', '4.6.3.beta', 'unknown', version + 'ish'])(
  'reports the path and release mismatch for %s',
  (stdout) => {
    expect(() => checkEngineVersion(executable, () => ({ status: 0, stdout }))).toThrow(
      `Expected Godot ${GODOT_VERSION}-stable, got ${stdout} from ${executable}`
    );
  }
);

it('fails a broken probe even if the output matches', () => {
  expect(() => checkEngineVersion(executable, () => ({ status: 1, stdout: version }))).toThrow('exit 1');
  expect(() => checkEngineVersion(executable, () => ({ error: new Error('timed out') }))).toThrow(
    'timed out'
  );
});
