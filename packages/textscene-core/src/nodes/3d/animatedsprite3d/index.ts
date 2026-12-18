import { nodeRegistry, type NodeTypeRegistration } from '../../../core/NodeRegistry';
import { parseAnimatedSprite3D } from './parser';

const animatedSprite3DRegistration: NodeTypeRegistration = {
  typeName: 'AnimatedSprite3D',
  parser: parseAnimatedSprite3D,
  readsRepeatedWrites: true,
};

nodeRegistry.register(animatedSprite3DRegistration);
