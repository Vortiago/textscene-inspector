import { nodeRegistry, type NodeTypeRegistration } from '../../../../core/NodeRegistry';
import { parsePhysicalBone3D } from './parser';

const physicalBone3DRegistration: NodeTypeRegistration = {
  typeName: 'PhysicalBone3D',
  parser: parsePhysicalBone3D,
  readsRepeatedWrites: true,
};

nodeRegistry.register(physicalBone3DRegistration);
