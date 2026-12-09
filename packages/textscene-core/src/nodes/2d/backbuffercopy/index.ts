/** BackBufferCopy registration: the parser. linterParser.ts holds the property validators. */

import { nodeRegistry, type NodeTypeRegistration } from '../../../core/NodeRegistry';
import { parseBackBufferCopy } from './parser';

const backBufferCopyRegistration: NodeTypeRegistration = {
  typeName: 'BackBufferCopy',
  parser: parseBackBufferCopy,
};

nodeRegistry.register(backBufferCopyRegistration);

export * from './parser';
export * from './types';
