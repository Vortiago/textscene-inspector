import { nodeRegistry, type NodeTypeRegistration } from '../../../core/NodeRegistry';
import { parseSkeleton3D } from './parser';

const skeleton3DRegistration: NodeTypeRegistration = {
  typeName: 'Skeleton3D',
  parser: parseSkeleton3D,
};

nodeRegistry.register(skeleton3DRegistration);

export * from './parser';
export * from './types';
