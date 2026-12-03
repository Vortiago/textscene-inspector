import { nodeRegistry, type NodeTypeRegistration } from '../../../core/NodeRegistry';
import { parseAnimatedSprite3D } from './parser';

const animatedSprite3DRegistration: NodeTypeRegistration = {
  typeName: 'AnimatedSprite3D',
  parser: parseAnimatedSprite3D,
};

nodeRegistry.register(animatedSprite3DRegistration);
