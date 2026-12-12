import { nodeRegistry, type NodeTypeRegistration } from '../../../../core/NodeRegistry';
import { parseAimModifier3D } from './parser';

const registration: NodeTypeRegistration = {
  typeName: 'AimModifier3D',
  readsRepeatedWrites: true,
  parser: parseAimModifier3D,
};

nodeRegistry.register(registration);
