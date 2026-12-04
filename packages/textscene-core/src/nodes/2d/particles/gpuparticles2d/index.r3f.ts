import { nodeComponentRegistry } from '../../../../r3f/NodeComponentRegistry';
import { GPUParticles2D } from './Component';

nodeComponentRegistry.register({
  typeName: 'GPUParticles2D',
  Component: GPUParticles2D,
  canvasItem: true,
  renderIntent: 'draws',
});
