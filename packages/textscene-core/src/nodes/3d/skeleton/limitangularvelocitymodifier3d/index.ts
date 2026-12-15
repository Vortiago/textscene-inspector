import { nodeRegistry } from '../../../../core/NodeRegistry';
import { parseLimitAngularVelocityModifier3D } from './parser';

nodeRegistry.register({
  typeName: 'LimitAngularVelocityModifier3D',
  readsRepeatedWrites: true,
  parser: parseLimitAngularVelocityModifier3D,
});
