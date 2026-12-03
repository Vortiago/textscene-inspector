/** The GPUParticles3D tests' shared emitters. */

import type { TscnNode } from '../../../../parser/types';
import { makeNode } from '../../../../parser/testing/parserKit';
import './index';

/** Four particles of a box each, under a process material named `Process`. */
export const ROW_OF_FOUR: Readonly<Record<string, string>> = {
  amount: '4',
  lifetime: '2.0',
  preprocess: '1.6',
  use_fixed_seed: 'true',
  seed: '7',
  process_material: 'SubResource("Process")',
  draw_pass_1: 'SubResource("Box")',
};

export function emitterNode(properties: Record<string, string>, name = 'Row'): TscnNode {
  return makeNode(name, 'GPUParticles3D', { rawProperties: properties });
}
