import { createTypeRegistry } from '../core/createTypeRegistry.js';
import type { NodeComponentRegistration } from './NodeComponentRegistry.js';

/** The registered node data, also read by scene passes outside the mounted component tree. */
export const nodeComponentRegistrations: ReturnType<typeof createTypeRegistry<NodeComponentRegistration>> =
  createTypeRegistry<NodeComponentRegistration>('NodeComponentRegistry');

export const poseModifierOf = (typeName: string) => nodeComponentRegistrations.get(typeName)?.poseModifier;
