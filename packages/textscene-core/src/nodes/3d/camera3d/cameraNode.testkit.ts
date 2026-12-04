/** A Camera3D node at Godot's defaults, for the tests of this slice. */

import type { TscnNode } from '../../../parser/types';
import { heading } from '../../../parser/testing/parserKit';
import { parseCamera3D } from './parser';
import type { Camera3DProperties } from './types';

export function makeCameraNode(overrides: Partial<Camera3DProperties> = {}): TscnNode {
  const properties: Camera3DProperties = {
    ...parseCamera3D(heading('Camera3D', { name: 'Cam' }), {}),
    ...overrides,
  };
  return {
    rawProperties: {},
    name: properties.name ?? 'Cam',
    type: 'Camera3D',
    children: [],
    properties,
  };
}
