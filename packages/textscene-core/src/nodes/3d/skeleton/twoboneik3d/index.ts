import { nodeRegistry, type NodeTypeRegistration } from '../../../../core/NodeRegistry';
import { parseTwoBoneIK3D } from './parser';

const registration: NodeTypeRegistration = {
  typeName: 'TwoBoneIK3D',
  readsRepeatedWrites: true,
  parser: parseTwoBoneIK3D,
};

nodeRegistry.register(registration);
