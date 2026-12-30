import { nodeRegistry, type NodeTypeRegistration } from '../../../core/NodeRegistry';
import { parsePath3D } from './parser';

const path3DRegistration: NodeTypeRegistration = {
  typeName: 'Path3D',
  parser: parsePath3D,
};

nodeRegistry.register(path3DRegistration);

export * from './parser';
export * from './types';
