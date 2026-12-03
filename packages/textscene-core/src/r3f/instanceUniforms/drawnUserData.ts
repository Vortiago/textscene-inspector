import { instanceUniformsUserData } from '../../shaders/uniforms/instanceUniforms';
import { visualLayersUserData } from '../visualLayers';
import type { NodeInstanceUniforms } from '../../shaders/uniforms/nodeInstanceUniforms';

/** The `userData` of each draw of an instance: its layers, and its instance uniforms' slots under a node. */
export const drawnUserData = (layers: number, node: NodeInstanceUniforms | null) => ({
  ...visualLayersUserData(layers),
  ...instanceUniformsUserData(node?.uniforms ?? null),
});
