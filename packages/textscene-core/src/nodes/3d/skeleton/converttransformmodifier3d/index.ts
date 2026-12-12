import { nodeRegistry, type NodeTypeRegistration } from '../../../../core/NodeRegistry';
import { parseConvertTransformModifier3D } from './parser';

const registration: NodeTypeRegistration = {
  typeName: 'ConvertTransformModifier3D',
  readsRepeatedWrites: true,
  parser: parseConvertTransformModifier3D,
};

nodeRegistry.register(registration);
