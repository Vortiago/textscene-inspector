import { nodeRegistry } from '../../../core/NodeRegistry';
import { parseRootMotionView } from './parser';

nodeRegistry.register({ typeName: 'RootMotionView', parser: parseRootMotionView });

export * from './parser';
export * from './types';
