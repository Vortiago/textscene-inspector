import { nodeRegistry, type NodeTypeRegistration } from '../../../../core/NodeRegistry';
import { parseLookAtModifier3D } from './parser';

const registration: NodeTypeRegistration = {
  typeName: 'LookAtModifier3D',
  readsRepeatedWrites: true,
  parser: parseLookAtModifier3D,
};

nodeRegistry.register(registration);
