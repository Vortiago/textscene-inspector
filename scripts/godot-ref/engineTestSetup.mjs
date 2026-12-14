/**
 * Global setup of the real-Godot tests: fails the run on a host without the engine, so a host that
 * cannot render never reports the tests as skipped.
 */

import { execFileSync, spawnSync } from 'node:child_process';
import { GODOT_VERSION } from '../godotVersion.mjs';
import { engineMissingMessage, missingEngineTools } from './engineTools.mjs';

export function checkEngineVersion(path, run = spawnSync) {
  const expected = `${GODOT_VERSION}.stable`;
  const { status, stdout, stderr, error } = run(path, ['--version'], { encoding: 'utf8', timeout: 10000 });
  const version = stdout?.trim();
  if (!error && status === 0 && (version === expected || version?.startsWith(expected + '.'))) return;
  const actual = version || error?.message || stderr?.trim() || 'no version';
  throw new Error(
    `Expected Godot ${GODOT_VERSION}-stable, got ${actual} from ${path} --version (exit ${status}).`
  );
}

export default function requireEngine() {
  const missing = missingEngineTools();
  if (missing.length > 0) throw new Error(engineMissingMessage(missing));
  checkEngineVersion(execFileSync('which', ['godot'], { encoding: 'utf8' }).trim());
}
