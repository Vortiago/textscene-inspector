import { resolve } from 'node:path';
import { scenesDir } from '../../parser/testing/parserKit';
import { fileBytes } from '@textscene/dev-kit';

/** Reads a path relative to the vendored `ragdoll_physics` demo. */
export function ragdollBytes(file: string): ArrayBuffer {
  return fileBytes(resolve(scenesDir(), 'demos/3d/ragdoll_physics', file));
}
