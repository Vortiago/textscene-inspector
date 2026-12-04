import { nodeRegistry, type NodeTypeRegistration } from '../../../core/NodeRegistry';
import { parseShaderGlobalsOverride } from './parser';

const shaderGlobalsOverrideRegistration: NodeTypeRegistration = {
  typeName: 'ShaderGlobalsOverride',
  parser: parseShaderGlobalsOverride,
};

nodeRegistry.register(shaderGlobalsOverrideRegistration);
