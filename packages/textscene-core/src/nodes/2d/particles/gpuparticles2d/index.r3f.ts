/**
 * GPUParticles2D is not drawn yet, so the badge reads "not implemented". The
 * Node2D base still mounts, for `visible` and the workspace split.
 */

import { nodeComponentRegistry } from '../../../../r3f/NodeComponentRegistry';
import { GPUParticles2D } from './Component';

nodeComponentRegistry.register({
  typeName: 'GPUParticles2D',
  Component: GPUParticles2D,
  canvasItem: true,
  renderIntent: 'pending',
});
